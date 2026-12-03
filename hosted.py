"""Run the password-protected deployment behind an HTTPS proxy."""
import base64
import hmac
import os
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from server import ROOT, Handler


class HostedHandler(Handler):
    def parse_request(self):
        if not super().parse_request():
            return False

        path = urlsplit(self.path).path
        if self.command in ('GET', 'HEAD') and path == '/healthz':
            return True

        authorization = self.headers.get('Authorization', '').encode('latin-1')
        if not hmac.compare_digest(authorization, self.server.owner_authorization):
            self.send_response(401)
            self.send_header('WWW-Authenticate', 'Basic realm="ChatSetting", charset="UTF-8"')
            self.end_headers()
            return False

        if self.command in ('GET', 'HEAD'):
            if path == '/':
                self.path = '/interface-sample.html'
                return True
            if path in ('/interface-sample.html', '/app.js', '/AB_conversation_template_v2.docx'):
                return True
            if path.startswith('/assets/'):
                asset = Path(self.translate_path(path)).resolve()
                if asset.is_relative_to(ROOT / 'assets') and asset.is_file():
                    return True
        if self.command == 'POST' and self.path in (
            '/api/parse', '/api/parse-link', '/api/extension-share', '/api/extension-import'
        ):
            expected_type = ('application/json' if path != '/api/parse' else
                             'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
            if self.headers.get_content_type() == expected_type and self.headers.get('Sec-Fetch-Site') != 'cross-site':
                return True
            self.send_error(403)
            return False

        self.send_error(404)
        return False

    def accepts_extension_request(self):
        return (self.headers.get('Sec-Fetch-Site') == 'same-origin'
                and self.headers.get_content_type() == 'application/json')

    def finish_extension_import(self, result):
        return result

    def send_head(self):
        if urlsplit(self.path).path == '/healthz':
            self.send_response(200)
            self.send_header('Content-Length', '0')
            revision = os.environ.get('RENDER_GIT_COMMIT', '')
            if re.fullmatch(r'[0-9a-f]{40}', revision):
                self.send_header('X-ChatSetting-Revision', revision)
            self.end_headers()
            return None
        return super().send_head()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        SimpleHTTPRequestHandler.end_headers(self)


def main():
    password = os.environ.get('CHATSETTING_PASSWORD', '')
    if len(password) < 16:
        raise SystemExit('Set CHATSETTING_PASSWORD to a password of at least 16 characters.')
    credentials = base64.b64encode(('owner:' + password).encode('utf-8'))
    port = int(os.environ.get('PORT', '10000'))
    with ThreadingHTTPServer(('0.0.0.0', port), HostedHandler) as server:
        server.owner_authorization = b'Basic ' + credentials
        print(f'ChatSetting is listening on port {port}.', flush=True)
        server.serve_forever()


if __name__ == '__main__':
    main()
