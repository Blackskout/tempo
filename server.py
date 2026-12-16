"""Loopback-only demo. Use adb reverse to share with one connected phone."""
import json, secrets, sys, threading, os
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

root = Path(__file__).resolve().parent
port = int(sys.argv[1]) if len(sys.argv)>1 else 18427
folder = root / ('.demo-'+str(port))
folder.mkdir(mode=0o700, exist_ok=True)
state = folder/'state.json'
key = folder/'key'
if not key.exists():
    key.write_text(secrets.token_urlsafe(24))
prefix = '/'+key.read_text()+'/'
host = '127.0.0.1:'+str(port)
lock = threading.Lock()
current = json.loads(state.read_bytes()) if state.exists() else dict(version=0, rows=None)
page = (root/'index.html').read_bytes()

class Demo(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def send(self,status,data=b'',mime='application/json'):
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        if data: self.wfile.write(data)
    def do_GET(self):
        if self.headers.get('Host')!=host: return self.send(403)
        if self.path in [prefix+'coach',prefix+'client']:
            return self.send(200,page,'text/html; charset=utf-8')
        if self.path!=prefix+'state': return self.send(404)
        snap=current
        if self.headers.get('X-Version')==str(snap['version']): return self.send(204)
        self.send(200,json.dumps(snap).encode())
    def do_POST(self):
        global current
        if (self.path!=prefix+'state' or self.headers.get('Host')!=host or
            self.headers.get('Origin')!='http://'+host or self.headers.get('Content-Type')!='application/json'):
            return self.send(403)
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=13000000: return self.send(413)
            body=json.loads(self.rfile.read(n))
            rows=body['rows']
            if not isinstance(rows,list) or len(rows)!=4: return self.send(400)
            with lock:
                if body['id']==current.get('id'): return self.send(200)
                if body['version']!=current['version']: return self.send(409)
                new=dict(rows=rows,version=current['version']+1,id=body['id'])
                temp=folder/'pending'
                temp.write_text(json.dumps(new))
                os.replace(temp,state)
                current=new
            self.send(200)
        except (ValueError,TypeError,KeyError): self.send(400)

if __name__=='__main__':
    ThreadingHTTPServer(('127.0.0.1',port),Demo).serve_forever()
