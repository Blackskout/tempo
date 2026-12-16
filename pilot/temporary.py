"""Start one localhost.run trial with an explicit, absolute deadline."""
import os,pathlib,re,signal,socket,subprocess,sys,tempfile,time,urllib.request
here=pathlib.Path(__file__).resolve().parent
os.umask(0o077)
end=int(sys.argv[1])
if not 0<end-time.time()<=7200:sys.exit('Deadline outside test window')
port=18433
with socket.socket() as check:
    check.bind(('127.0.0.1',port))
folder=pathlib.Path(tempfile.mkdtemp(prefix='tempo-trial-')).resolve()
os.chdir(folder)
print(f'Папка теста {folder} · тренер http://127.0.0.1:{port}/',flush=True)
(folder/'hosts').write_bytes((here.parent/'.pilot-private'/'lr'/'hosts').read_bytes())
key=subprocess.check_output(['ssh-keygen','-lf','hosts']).decode().splitlines()
if len(key)!=1 or key[0].split()[1]!='SHA256:pG6qrBxubYfWa1Zadu/V0NUgjEDiBds/7e2xzte/QNM':
    sys.exit('Unverified host')
procs=[]
def stop(*args):
    raise SystemExit
def alive():
    return time.time()<end and all(p.poll() is None for p in procs)
signal.signal(signal.SIGTERM,stop)
signal.signal(signal.SIGHUP,stop)
with open('trial.log','wb') as log:
    def start(args):
        procs.append(subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=log,stderr=log))
    try:
        start([sys.argv[2],str(here/'app.cjs'),str(folder),str(port),str(end*1000)])
        for _ in range(25):
            if not alive():sys.exit(1)
            try:
                with urllib.request.urlopen(f'http://127.0.0.1:{port}/',timeout=2) as res:
                    if 'ТЕМП' in res.read().decode():break
            except OSError: time.sleep(.2)
        else:sys.exit(2)
        if not alive() or not (folder/'owner').is_file():sys.exit(2)
        start(['ssh','-F','/dev/null','-T','-o','UserKnownHostsFile='+str(folder/'hosts'),
          '-o','GlobalKnownHostsFile=/dev/null',
          '-o','StrictHostKeyChecking=yes','-o','HostKeyAlgorithms=ssh-ed25519',
          '-o','IdentityAgent=none','-o','IdentityFile=none','-o','BatchMode=yes',
          '-o','ExitOnForwardFailure=yes','-o','ConnectTimeout=12','-o','ServerAliveInterval=30',
          '-o','ServerAliveCountMax=3','-R',f'80:127.0.0.1:{port}','nokey@localhost.run'])
        previous=None
        started=time.time()
        with open('trial.log',errors='replace') as stream:
            while alive():
                line=stream.readline()
                if not line:
                    if not previous and time.time()-started>45:sys.exit(4)
                    time.sleep(.25)
                    continue
                m=re.search(r'tunneled with tls termination, (https://[a-z0-9-]+\.(?:app\.)?lhr\.life)\s*$',line)
                if m and m[1]!=previous:
                    previous=m[1]
                    (folder/'new-origin').write_text(previous)
                    os.replace(folder/'new-origin',folder/'origin')
                    print('Trial address updated',flush=True)
    finally:
        for p in procs:
            if p.poll() is None:p.terminate()
        for p in procs:
            try:p.wait(timeout=3)
            except subprocess.TimeoutExpired:p.kill()
