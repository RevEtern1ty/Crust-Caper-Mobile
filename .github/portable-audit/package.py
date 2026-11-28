from pathlib import Path
from hashlib import file_digest
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED
import json
import os
import shutil
import subprocess

sha = os.environ["SOURCE_SHA"]
root = Path(os.environ["RUNNER_TEMP"]) / "portable-audit"
stage = root / "stage"
transfer = root / "transfer"
output = root / "delivery"
output.mkdir(parents=True)
source = "source/CrustCaper-Connected-Source.zip"
tar = "images/images-linux-amd64.tar"
lockname = "images/images.lock.json"
files = [tar, lockname, source, "START_RU.txt"]
filename = f"CrustCaper-Deploy-Linux-amd64-{sha[:7]}.zip"
def digest(p):
    with p.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()

def run(*command):
    return subprocess.check_output(command, text=True).strip()

assert run("git", "rev-parse", "HEAD") == sha
(stage / "source").mkdir()
run("git", "-c", "core.autocrlf=false", "archive", "--format=zip", "--prefix=Crust-Caper-Mobile/", f"--output={stage / source}", sha)
shutil.copyfile(Path(__file__).with_name("START_RU.txt"), stage / "START_RU.txt")
(stage / "SHA256SUMS").write_text("".join(f"{digest(stage / name)}  {name}\n" for name in files))
with ZipFile(output / filename, "x") as bundle:
    for name in [*files, "SHA256SUMS"]:
        bundle.write(stage / name, name, compress_type=ZIP_STORED if name == source else ZIP_DEFLATED, compresslevel=6)
with ZipFile(output / filename) as bundle:
    assert bundle.testzip() is None and bundle.namelist() == [*files, "SHA256SUMS"]
    bundle.extractall(transfer)
for name in files:
    assert digest(transfer / name) == digest(stage / name)
with ZipFile(transfer / source) as src:
    assert src.comment.decode() == sha and src.testzip() is None
lock = json.loads((transfer / lockname).read_text())
assert lock["revision"] == sha and lock["platform"] == "linux/amd64"
assert lock["archive"]["sha256"] == digest(transfer / tar)
assert lock["archive"]["bytes"] == (transfer / tar).stat().st_size
assert set(lock["images"]) == {"api", "catalog", "edge"}
for role, image in lock["images"].items():
    assert not run("docker", "image", "ls", "--filter", "reference=" + image["tag"], "--format", "{{.Repository}}:{{.Tag}}")
# Source builds and Caddy are untagged before re-import. Verify immutable IDs and revision labels after re-import.
for ref in ("crustcaper-api:audit", "crustcaper-catalog:audit", lock["caddySource"]):
    run("docker", "image", "rm", ref)
launcher = ["node", "server/tooling/package-deployment.mjs"]
pins = root / "checked.env"
run(*launcher, "load", transfer / "images", "--output", pins)
run(*launcher, "verify", transfer / "images")
assert len(pins.read_text().splitlines()) == 3
for role, image in lock["images"].items():
    info = json.loads(run("docker", "image", "inspect", "--platform", "linux/amd64", image["tag"]))[0]
    assert info["Id"] in (image["config"], image["platformManifest"])
    assert info["Os"] == "linux" and info["Architecture"] == "amd64"
    if role != "edge":
        assert info["Config"]["Labels"]["org.opencontainers.image.revision"] == sha
api = run("docker", "create", lock["images"]["api"]["tag"])
try:
    run("docker", "cp", api + ":/app/app.jar", root / "api.jar")
finally:
    run("docker", "rm", api)
with ZipFile(root / "api.jar") as jar:
    name = "BOOT-INF/classes/com/crustcaper/api/LocalCatalog.class"
    bytecode = jar.read(name)
    for marker in ["Toasted bun", "Umugati utwitswe buhoro", "catalog_recipe_approvals", "recipe_version IS NULL"]:
        assert marker.encode() in bytecode, marker
proof = {"revision": sha, "audit_commit": os.environ["GITHUB_SHA"], "run_id": int(os.environ["GITHUB_RUN_ID"]),
         "platform": "linux/amd64", "export_reload_verify": "passed", "api_source_recipe_markers": 4,
         "jar_sha256": digest(root / "api.jar"), "filename": filename, "package_sha256": digest(output / filename),
         "package_bytes": (output / filename).stat().st_size, "files": {n: digest(transfer / n) for n in files},
         "images": lock["images"], "caddySource": lock["caddySource"], "docker_server_version": run("docker", "version", "--format", "{{.Server.Version}}")}
(output / "portable-proof.json").write_text(json.dumps(proof, indent=2) + "\n")
print(json.dumps(proof, indent=2))
