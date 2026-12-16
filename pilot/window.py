"""One temporary test. Limit the lifetime of BOTH the app and its tunnel."""
import os, re, signal, socket, subprocess, sys, tempfile, time, urllib.request, pathlib, shutil

here=pathlib.Path(__file__).resolve().parent
private=here.parent/'.pilot-private'
os.umask(0o077)
node=shutil.which('node') or sys.argv[1]
now=int(time.time()*1000)
deadline=min(now+7200000, int(sys.argv[2])) if len(sys.argv)>2 else now+7200000
if deadline<=now:sys.exit(1)
port=18434
with socket.socket() as check:
    check.bind(('127.0.0.1',port))
out=pathlib.Path(tempfile.mkdtemp(prefix='tempo-trial-')).resolve()
os.chdir(out)
print(f'Папка теста {out} · тренер http://127.0.0.1:{port}/',flush=True)
(out/'until').write_text(str(deadline))
children=[]
def stop(*args):
    raise SystemExit
def alive():
    return time.time()*1000<deadline and all(child.poll() is None for child in children)
def start(args):
    p=subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=log,stderr=log)
    children.append(p)
    return p
signal.signal(signal.SIGTERM,stop)
signal.signal(signal.SIGHUP,stop)
with open('window.log','wb',buffering=0) as log:
    try:
        start([node,str(here/'app.cjs'),str(out),str(port),str(deadline)])
        for _ in range(30):
            if not alive(): sys.exit(1)
            try:
                with urllib.request.urlopen(f'http://127.0.0.1:{port}/',timeout=2) as res:
                    if 'ТЕМП' in res.read().decode():break
            except OSError: time.sleep(.2)
        else: sys.exit(2)
        edges=[]
        for ip in sys.argv[3:]:
            import ipaddress
            edges.extend(['--edge',str(ipaddress.IPv4Address(ip))+':7844'])
        if not alive() or not (out/'owner').is_file():sys.exit(2)
        start([str(private/'cloudflared'),'tunnel','--no-autoupdate','--no-prechecks','--protocol','quic',*edges,'--url',f'http://127.0.0.1:{port}'])
        for _ in range(100):
            if not alive():sys.exit(3)
            match=re.search(r'https://[a-z0-9-]+\.trycloudflare\.com\b',pathlib.Path('window.log').read_text(errors='replace'))
            if match:
                (out/'origin').write_text(match.group(0))
                break
            time.sleep(.5)
        else:sys.exit(4)
        while alive(): time.sleep(.5)
    finally:
        for child in children:
            if child.poll() is None:child.terminate()
        for child in children:
            try:child.wait(timeout=4)
            except subprocess.TimeoutExpired:child.kill()
