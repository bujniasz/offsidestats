"""Manage the local OffsideStats VM from the laptop."""

import json
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path


VM = "offsidestats"
HOSTNAME = "offsidestats.test"
INVENTORY = "ansible/inventory.ini"
IMAGE = Path.home() / "vm-images/ubuntu-24.04-server-cloudimg-amd64.img"
DISK = Path("/var/lib/libvirt/images/offsidestats.qcow2")
LIBVIRT = "qemu:///system"


def virsh(*args):
    return subprocess.check_output(["virsh", "-c", LIBVIRT, *args], text=True)


def vm_config():
    info = subprocess.check_output(
        ["ansible-inventory", "-i", INVENTORY, "--host", "offsidestats-vm"], text=True
    )
    host = json.loads(info)
    address = host["ansible_host"]
    key = Path(host["ansible_ssh_private_key_file"]).expanduser()
    return address, key


def reserve_address(address, domain):
    if "default" not in virsh("net-list", "--name").splitlines():
        virsh("net-start", "default")
    network = ET.fromstring(virsh("net-dumpxml", "default"))
    reservation = network.find(f"./ip/dhcp/host[@ip='{address}']")
    if domain is not None:
        mac = domain.find("./devices/interface/mac").get("address")
    elif reservation is not None and reservation.get("name") == VM:
        mac = reservation.get("mac")
    else:
        mac = "52:54:00:" + uuid.uuid4().bytes[:3].hex(":")

    if reservation is not None:
        if reservation.get("mac") != mac:
            sys.exit(f"Address {address} is reserved for another VM.")
        return mac

    for lease in virsh("net-dhcp-leases", "default").splitlines():
        if f"{address}/" in lease and mac not in lease:
            sys.exit(f"Address {address} is already in use.")
    host = f"<host mac='{mac}' name='{VM}' ip='{address}'/>"
    virsh("net-update", "default", "add", "ip-dhcp-host", host, "--live", "--config")
    return mac


def create_vm(mac, key):
    public_key = key.with_suffix(key.suffix + ".pub")
    for path in (IMAGE, public_key):
        if not path.is_file():
            sys.exit(f"Missing file: {path}")

    # Resize a copy so the original Ubuntu image remains reusable after a reset.
    with tempfile.TemporaryDirectory() as directory:
        disk = Path(directory) / DISK.name
        shutil.copyfile(IMAGE, disk)
        subprocess.run(["qemu-img", "resize", disk, "20G"], check=True)
        virsh("vol-create-as", "images", DISK.name, "20G", "--format", "qcow2")
        virsh("vol-upload", "--pool", "images", DISK.name, str(disk))

    subprocess.run([
        "virt-install", "--connect", LIBVIRT, "--name", VM, "--virt-type", "kvm",
        "--memory", "3072", "--vcpus", "2", "--os-variant", "generic",
        "--disk", f"path={DISK},format=qcow2,bus=virtio",
        "--network", f"network=default,model=virtio,mac={mac}",
        "--import", "--cloud-init", f"clouduser-ssh-key={public_key}",
        "--graphics", "none", "--noautoconsole",
    ], check=True)


def configure_hostname(address):
    for line in Path("/etc/hosts").read_text().splitlines():
        fields = line.partition("#")[0].split()
        if HOSTNAME in fields[1:]:
            if fields[0] != address:
                sys.exit(f"Update {HOSTNAME} in /etc/hosts to {address} first.")
            return
    subprocess.run(["sudo", "tee", "-a", "/etc/hosts"], input=f"\n{address} {HOSTNAME}\n",
                   text=True, check=True)


def up(domain):
    address, key = vm_config()
    for path in (key, Path(".env")):
        if not path.is_file():
            sys.exit(f"Missing file: {path}")
    mac = reserve_address(address, domain)
    if domain is None:
        create_vm(mac, key)
    elif VM not in virsh("list", "--name").splitlines():
        virsh("start", VM)

    subprocess.run([
        "ansible-playbook", "-i", INVENTORY, "ansible/site.yml",
        "--ssh-common-args=-o StrictHostKeyChecking=accept-new",
    ], check=True)
    configure_hostname(address)
    url = f"http://{HOSTNAME}/"
    subprocess.run(["curl", "-fsS", "--max-time", "10", "-o", "/dev/null", url], check=True)
    print(f"OffsideStats is ready at {url}")


def down():
    if VM not in virsh("list", "--name").splitlines():
        return
    virsh("shutdown", VM)
    for _ in range(60):
        if VM not in virsh("list", "--name").splitlines():
            return
        time.sleep(1)
    sys.exit("VM is still running. Shutdown timed out.")


def reset(domain):
    disks = domain.findall("./devices/disk[@device='disk']")
    if len(disks) != 1 or disks[0].find("source").get("file") != str(DISK):
        sys.exit("Unexpected VM disk configuration. Reset cancelled.")
    address, _ = vm_config()
    if input(f"Delete {VM} and all data on {DISK}? Type {VM} to confirm: ") != VM:
        sys.exit("Reset cancelled.")
    down()
    virsh("undefine", VM, "--storage", str(DISK))
    # The rebuilt VM will have a new SSH host key at the same address.
    if subprocess.run(["ssh-keygen", "-F", address], stdout=subprocess.DEVNULL).returncode == 0:
        subprocess.run(["ssh-keygen", "-R", address], check=True)


if __name__ == "__main__":
    action = sys.argv[1]
    exists = VM in virsh("list", "--all", "--name").splitlines()
    domain = ET.fromstring(virsh("dumpxml", VM)) if exists else None
    if action == "up":
        up(domain)
    elif action == "down":
        down()
    elif action == "reset" and domain is not None:
        reset(domain)
