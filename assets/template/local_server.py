"""仅在本机提供复习页面，并将学习记录提交到SQLite文件。"""
import argparse
import json
import sqlite3
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


def run(port=8767, data_dir=None):
    root = Path(__file__).resolve().parent
    course_id = json.loads((root / "course.json").read_text(encoding="utf-8"))["id"]
    data = Path(data_dir) if data_dir else root / '.study-data'
    data.mkdir(parents=True, exist_ok=True)
    database = data / f"site-{course_id}.sqlite3"
    with sqlite3.connect(database) as db:
        db.execute('CREATE TABLE IF NOT EXISTS progress (id INTEGER PRIMARY KEY, revision INTEGER, state TEXT, client TEXT, sequence INTEGER)')
        db.execute('CREATE TABLE IF NOT EXISTS snapshots (revision INTEGER PRIMARY KEY, state TEXT)')
    origin = f'http://127.0.0.1:{port}'

    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def permitted(self):
            return (self.headers.get('Host') == f'127.0.0.1:{port}'
                    and self.headers.get('Origin') in (None, origin)
                    and self.headers.get('Sec-Fetch-Site') not in ('cross-site',))

        def reply(self, status, value):
            body = json.dumps(value, ensure_ascii=False).encode('utf-8')
            self.send_response(status)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if not self.permitted():
                return self.reply(403, {'error': '只允许本机同源访问'})
            path = urlsplit(self.path).path
            if path == '/api/health':
                return self.reply(200, {'app': 'study-site', 'siteId': course_id, 'disk_storage': True})
            if path == '/api/state':
                try:
                    with sqlite3.connect(database) as db:
                        row = db.execute('SELECT revision,state,client FROM progress WHERE id=1').fetchone()
                    return self.reply(200, {'siteId': course_id, 'revision': row[0] if row else 0, 'state': json.loads(row[1]) if row else None, 'client': row[2] if row else None})
                except (sqlite3.Error, ValueError):
                    return self.reply(500, {'error': '记录文件暂时无法读取，未覆盖原记录'})
            if path.startswith('/api/'):
                return self.reply(404, {'error': '接口不存在'})
            return super().do_GET()

        def end_headers(self):
            if not urlsplit(self.path).path.startswith('/api/'):
                self.send_header('Cache-Control', 'no-cache')
            super().end_headers()

        def do_POST(self):
            if not self.permitted():
                return self.reply(403, {'error': '只允许本机同源保存'})
            if urlsplit(self.path).path != '/api/state':
                return self.reply(404, {'error': '接口不存在'})
            if self.headers.get_content_type() != 'application/json':
                return self.reply(415, {'error': '需要JSON格式'})
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= 20_000_000:
                    return self.reply(413, {'error': '记录大小超出限制'})
                payload = json.loads(self.rfile.read(length))
                state, client, sequence, base = (payload[k] for k in ('state', 'client', 'sequence', 'revision'))
                if (not isinstance(state, dict) or state.get('version') != 1 or state.get('siteId') != course_id
                        or not isinstance(state.get('attempts'), list)
                        or not isinstance(client, str) or not 1 <= len(client) <= 80
                        or type(sequence) is not int or sequence < 1
                        or type(base) is not int or base < 0):
                    raise ValueError('无效的学习记录')
                with sqlite3.connect(database, timeout=10) as db:
                    db.execute('PRAGMA synchronous=FULL')
                    db.execute('BEGIN IMMEDIATE')
                    row = db.execute('SELECT revision,state,client,sequence FROM progress WHERE id=1').fetchone()
                    revision = row[0] if row else 0
                    if row and row[2] == client and sequence <= row[3]:
                        return self.reply(200, {'revision': revision})
                    if base != revision and (not row or row[2] != client):
                        return self.reply(409, {'error': '其他窗口已经更新记录，请先导出本页备份，再刷新恢复', 'revision': revision})
                    if row:
                        db.execute('INSERT OR REPLACE INTO snapshots VALUES (?,?)', (revision, row[1]))
                        if 'referenceAnswers' not in state:
                            old_answers = json.loads(row[1]).get('referenceAnswers')
                            if old_answers is not None:
                                state['referenceAnswers'] = old_answers
                    serialized = json.dumps(state, ensure_ascii=False, separators=(',', ':'))
                    revision += 1
                    db.execute('INSERT OR REPLACE INTO progress VALUES (1,?,?,?,?)', (revision, serialized, client, sequence))
                    db.execute('DELETE FROM snapshots WHERE revision NOT IN (SELECT revision FROM snapshots ORDER BY revision DESC LIMIT 30)')
                # 退出事务后才通知页面“已保存”。
                return self.reply(200, {'revision': revision})
            except (ValueError, KeyError, TypeError, json.JSONDecodeError):
                return self.reply(400, {'error': '记录格式不正确，未覆盖旧记录'})
            except (sqlite3.Error, OSError):
                return self.reply(500, {'error': '写入电脑失败，请导出备份；原记录仍保留'})

    server = ThreadingHTTPServer(('127.0.0.1', port), partial(Handler, directory=str(root / 'dist')))
    print(f'{origin}/', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8767)
    parser.add_argument('--data-dir')
    args = parser.parse_args()
    try:
        run(args.port, args.data_dir)
    except OSError as exc:
        parser.exit(1, f"本机服务无法启动：{exc}。若端口已占用，可用 --port 8768。\n")
