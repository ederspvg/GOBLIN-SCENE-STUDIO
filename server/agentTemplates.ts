export function generateOpenCodeSkillMd(baseUrl: string): string {
  return `---
name: goblin-scene-studio
description: >
  On-demand UUH: As Ruínas de Tapera 3D scenario packager via GOBLIN-SCENE-STUDIO REST CLI.
  Load ONLY when creating or updating a Godot 4.8 scenario kit, texture set, or CENA.MD manifest.
  Spends zero idle MCP tokens during regular gameplay coding turns.
---

# GOBLIN-SCENE-STUDIO Agent Skill (Zero-Token Idle Architecture)

## Golden Rule (Never Waste Tokens)
- **DO NOT** inspect exported \`.glb\` or \`.png\` binary files.
- **ALWAYS** read only \`data/cenas/<scene_id>/CENA.MD\` and \`data/manifests/<scene_id>_manifest.json\` (~100 tokens).

## Workflow via Stdlib Python CLI
Set environment variables locally (never commit \`.env\`):
\`\`\`bash
export GOBLIN_STUDIO_URL="${baseUrl}"
export GOBLIN_API_TOKEN="<your-32+-char-token>"
\`\`\`

1. List canonical locations:
\`\`\`bash
python3 tools/goblin_studio_client.py locations
\`\`\`

2. Generate a multi-level Godot 4.8 scenario package & extract directly into UUH-TAPERA root:
\`\`\`bash
python3 tools/goblin_studio_client.py generate \\
  --mapa-id LOC_SW_BARES \\
  --scene-id bar_motos_2andares \\
  --kit z01_osasco_neon \\
  --scope full_location \\
  --framing mixed \\
  --floors 2 \\
  --prompt "Bar de dois andares com mezanino, escada interna e estacionamento de motos na lateral" \\
  --unzip-dir .
\`\`\`

3. Read only \`data/cenas/<scene_id>/CENA.MD\` to place doors, lights, triggers, stairs, and \`uuh_noir\` materials.
`;
}

export function generateGoblinStudioClientPy(baseUrl: string): string {
  return `#!/usr/bin/env python3
"""
tools/goblin_studio_client.py
Zero-dependency (Python stdlib only) REST CLI for GOBLIN-SCENE-STUDIO.
Keeps OpenCode / AI coding agents at 0 idle MCP schema tokens.
"""
import argparse
import io
import json
import os
import sys
import urllib.error
import urllib.request
import zipfile


def get_config():
    base_url = os.environ.get("GOBLIN_STUDIO_URL", "${baseUrl}").rstrip("/")
    token = os.environ.get("GOBLIN_API_TOKEN", "").strip()
    return base_url, token


def api_request(method: str, path: str, body=None, expect_bytes=False):
    base_url, token = get_config()
    url = f"{base_url}{path}"
    headers = {"Accept": "application/octet-stream" if expect_bytes else "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read()
            return raw if expect_bytes else json.loads(raw.decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        print(f"[goblin-cli] HTTP {exc.code}: {detail}", file=sys.stderr)
        sys.exit(1)


def safe_unzip(zip_bytes: bytes, target_dir: str):
    target_abs = os.path.abspath(target_dir)
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        for member in zf.infolist():
            dest = os.path.abspath(os.path.join(target_abs, member.filename))
            if not dest.startswith(target_abs + os.sep):
                raise ValueError(f"Blocked unsafe zip entry: {member.filename}")
            if member.is_dir():
                os.makedirs(dest, exist_ok=True)
            else:
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with zf.open(member) as src, open(dest, "wb") as dst:
                    dst.write(src.read())


def main():
    parser = argparse.ArgumentParser(description="GOBLIN-SCENE-STUDIO REST CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("health", help="Check studio health and Plan B config")
    sub.add_parser("locations", help="List canonical UUH-TAPERA locations")

    gen = sub.add_parser("generate", help="Generate and optionally unzip a Godot 4.8 package")
    gen.add_argument("--mapa-id", required=True)
    gen.add_argument("--scene-id", required=True)
    gen.add_argument("--kit", default="z01_osasco_neon")
    gen.add_argument("--scope", default="full_location", choices=["full_location", "sub_area", "kit_module", "textures_only"])
    gen.add_argument("--framing", default="mixed", choices=["exterior", "interior", "mixed"])
    gen.add_argument("--width", type=float, default=16.0)
    gen.add_argument("--depth", type=float, default=12.0)
    gen.add_argument("--height", type=float, default=3.6)
    gen.add_argument("--floors", type=int, default=None, choices=[1, 2, 3], help="Number of above-ground floors (1-3)")
    gen.add_argument("--basement", action="store_true", help="Include underground sublevel Z=-1")
    gen.add_argument("--prompt", default="", help="Optional architectural prompt for AI multi-level floorplan")
    gen.add_argument("--unzip-dir", default="", help="Optional target root directory to extract package")

    st = sub.add_parser("status", help="Fetch job status by job_id")
    st.add_argument("job_id")

    args = parser.parse_args()

    if args.cmd == "health":
        print(json.dumps(api_request("GET", "/api/v1/health"), indent=2))
    elif args.cmd == "locations":
        print(json.dumps(api_request("GET", "/api/v1/locations"), indent=2))
    elif args.cmd == "status":
        print(json.dumps(api_request("GET", f"/api/v1/jobs/{args.job_id}"), indent=2))
    elif args.cmd == "generate":
        payload = {
            "mapa_id": args.mapa_id,
            "scene_id": args.scene_id,
            "kit": args.kit,
            "scope": args.scope,
            "framing": args.framing,
            "envelope": {"width": args.width, "depth": args.depth, "height": args.height},
        }
        if args.floors is not None:
            payload["floor_count"] = args.floors
        if args.basement:
            payload["include_basement"] = True
        if args.prompt:
            payload["prompt"] = args.prompt
        job = api_request("POST", "/api/v1/jobs", payload)
        print(json.dumps(job, indent=2))
        if args.unzip_dir and job.get("jobId"):
            zip_bytes = api_request("GET", f"/api/v1/jobs/{job['jobId']}/download", expect_bytes=True)
            safe_unzip(zip_bytes, args.unzip_dir)
            print(f"[goblin-cli] Extracted {job['fileCount']} files into {os.path.abspath(args.unzip_dir)}")
            print(f"[goblin-cli] Next: read data/cenas/{args.scene_id}/CENA.MD (do NOT read .glb/.png)")


if __name__ == "__main__":
    main()
`;
}

export function generateOpenCodeJsonSnippet(baseUrl: string): string {
  return JSON.stringify(
    {
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        goblin_scene_studio: {
          type: 'remote',
          url: `${baseUrl}/mcp`,
          enabled: false,
          disabled: true,
          headers: {
            Authorization: 'Bearer {env:GOBLIN_API_TOKEN}',
          },
        },
      },
      agent: {
        scene_builder: {
          description:
            'Dedicated UUH-TAPERA 3D level-design subagent. Only this subagent activates GOBLIN-SCENE-STUDIO MCP so regular turns spend 0 idle schema tokens.',
          mode: 'subagent',
          tools: {
            'goblin_scene_studio_*': true,
          },
        },
      },
    },
    null,
    2,
  );
}
