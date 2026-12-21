from pathlib import Path
import gzip, hashlib, io, re, tarfile

import sys
root = Path(__file__).resolve().parents[1]
dns = Path(sys.argv[1])
if dns.read_bytes()[:4] != b'\x7fELF' or dns.read_bytes()[18:20] != b'\xb7\x00':
    raise SystemExit('Expected an ARM64 Linux DNS binary')
out = Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
versions = {}
assets = []

def sha(data):
    return hashlib.sha256(data).hexdigest()

def tar(files):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w', format=tarfile.USTAR_FORMAT) as archive:
        directories = set()
        for name, data, mode in files:
            # opkg does not create missing parents for ordinary file entries.
            for parent in reversed(Path(name).parents):
                if parent == Path('.') or parent in directories:
                    continue
                directories.add(parent)
                directory = tarfile.TarInfo('./' + parent.as_posix() + '/')
                directory.type = tarfile.DIRTYPE
                directory.mode = 0o755
                directory.uname = directory.gname = 'root'
                archive.addfile(directory)
            member = tarfile.TarInfo('./' + name)
            member.size = len(data)
            member.mode = mode
            member.uname = member.gname = 'root'
            archive.addfile(member, io.BytesIO(data))
    return gzip.compress(buffer.getvalue(), mtime=0)

for name, directory, arch in (
    ('device-egress', 'device-egress', 'aarch64_generic'),
    ('luci-app-device-egress', 'luci-app-device-egress', 'all'),
    ('bftexit', 'luci-app-device-egress', 'all'),
):
    project = root / directory
    make = (project / 'Makefile').read_text()
    version = re.search(r'^PKG_VERSION:=(\S+)', make, re.M)[1] + '-' + re.search(r'^PKG_RELEASE:=(\S+)', make, re.M)[1]
    versions[name] = version
    settings = re.search(rf'^define Package/{name}\n(.*?)^endef$', make, re.M | re.S)[1]
    depends = re.search(r'DEPENDS:=(.*)', settings)[1].strip().split()
    extra = re.search(r'EXTRA_DEPENDS:=(.*)', settings)
    if extra:
        replacement = extra[1].strip()
        dep = replacement.split(' ', 1)[0]
        depends = [item for item in depends if item.lstrip('+') != dep] + [replacement]
    desc = re.search(r'TITLE:=(.*)', settings)[1].strip()
    section = re.search(r'SECTION:=(.*)', settings)[1].strip()
    payload = []
    install = re.search(rf'^define Package/{name}/install\n(.*?)^endef$', make, re.M | re.S)[1]
    for line in install.splitlines():
        parts = line.strip().split()
        if parts[0] not in ('$(INSTALL_BIN)', '$(INSTALL_DATA)'):
            continue
        mode = 0o755 if parts[0] == '$(INSTALL_BIN)' else 0o644
        target = parts[-1].removeprefix('$(1)/')
        for source in parts[1:-1]:
            local = project / source
            dest = target + local.name if target.endswith('/') else target
            data = local.read_bytes().replace(b'\r\n', b'\n')
            payload.append((dest, data, mode))
    if name == 'device-egress':
        payload.append(('usr/libexec/device-egress-dns', dns.read_bytes(), 0o755))
    control = f'Package: {name}\nVersion: {version}\nArchitecture: {arch}\nSection: {section}\nPriority: optional\nDepends: {", ".join(x.lstrip("+") for x in depends)}\nInstalled-Size: {sum(len(f[1]) for f in payload)}\nDescription: {desc}\n'
    controls = [('control', control.encode(), 0o644)]
    for step in ('prerm','postinst','postrm'):
        match = re.search(rf'^define Package/{name}/{step}\n(.*?)^endef$', make, re.M | re.S)
        if match:
            controls.append((step, match[1].replace('$$', '$').encode(), 0o755))
    ipk = tar([('debian-binary',b'2.0\n',0o644),('control.tar.gz',tar(controls),0o644),('data.tar.gz',tar(payload),0o644)])
    assets.append((f'{name}_{version}_{arch}.ipk',ipk,0o644))

install = '''#!/bin/sh
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Run this installer as root." >&2; exit 1; }
command -v opkg >/dev/null || { echo "This installer requires ImmortalWrt with opkg." >&2; exit 1; }
opkg print-architecture | grep -q '^arch aarch64_generic ' ||
    { echo "This bundle requires aarch64_generic firmware." >&2; exit 1; }

for opt in flow_offloading flow_offloading_hw; do
    case "$(uci -q get "firewall.@defaults[0].$opt" || :)" in
        1|true|on|yes) echo "Disable flow offloading in Network > Firewall first." >&2; exit 1 ;;
    esac
done
if nft list table inet fw4 2>/dev/null | grep -Eq 'flowtable |flow add @'; then
    echo "Active flow offloading detected. Disable it before installation." >&2; exit 1
fi
cd "$(dirname "$0")"
sha256sum -c <<'SUMS'
'''+ ''.join(f'{sha(data)}  {name}\n' for name,data,_ in assets) + '''SUMS

opkg install ''' + ' '.join(f'./{name}' for name,_,_ in assets) + '''
for asset in panel access widgets overview subscriptions rulesets; do
    test -s "/www/luci-static/resources/view/device-egress/$asset-v57.js" || exit 1
done
fw4 check
fw4 reload
/etc/init.d/device-egress enable
/etc/init.d/device-egress start
bftlocal doctor
echo 'BFT Local 2.2.1 installed.'
'''
bundle = tar([('install.sh',install.encode(),0o755),*assets])
name = 'bftexit-install-v2.2.1-aarch64_generic.tar.gz'
(out / name).write_bytes(bundle)
print(name,sha(bundle))
