"""Keep just the demo mapping alive for the current three-hour test window."""
import subprocess,sys,time,hashlib
adb,device=sys.argv[1:]
def run(*args):
    return subprocess.check_output([adb,'-s',device,*args],timeout=5,stderr=subprocess.DEVNULL)
def identity():
    return hashlib.sha256(run('shell','getprop','ro.serialno')).digest()
serial=identity()
end=time.monotonic()+10800
while time.monotonic()<end:
    try:
        if b'tcp:18427' not in run('reverse','--list') and identity()==serial:
            run('reverse','--no-rebind','tcp:18427','tcp:18427')
    except subprocess.SubprocessError:
        pass
    time.sleep(5)
