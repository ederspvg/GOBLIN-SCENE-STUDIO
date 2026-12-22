# MANUAL-AGENTE-GOBLIN-SCENE-STUDIO.MD

> **Guia operacional Zero-Token e Roteiro de Testes para Agentes de IA**  
> Serviço: **GOBLIN-SCENE-STUDIO** (`UUH: As Ruínas de Tapera` · Godot 4.8 `gl_compatibility`)  
> Recurso em foco: **Geração e Empacotamento de Cenários Multi-Andar (`Z=-1`, `L0`, `L1`, `L2`)**

---

## 1. Regra de Ouro (Zero-Token Policy)

Para evitar desperdício de janela de contexto:
- **NUNCA** leia nem faça dump de arquivos binários `.glb` ou `.png` gerados pelo estúdio.
- **SEMPRE** leia apenas:
  1. `data/cenas/<scene_id>/CENA.MD`
  2. `data/manifests/<scene_id>_manifest.json`
  3. `scenes/world/modules/<kit>/<scene_id>.tscn` (somente se precisar checar os `Marker3D` de sockets)

---

## 2. Configuração e Autenticação (Fail-Closed)

Todas as rotas `/api/v1/*` (exceto `/api/v1/health`) e `/mcp` exigem Bearer Token (`Authorization: Bearer <GOBLIN_API_TOKEN>`).

Defina as variáveis no shell antes de executar os testes (nunca faça commit de `.env` nem exponha tokens em logs):

```bash
export GOBLIN_STUDIO_URL="https://ais-pre-acl6kazhtzybte3nkm32ti-182327808427.us-west1.run.app"
# ou localmente no Plano B:
# export GOBLIN_STUDIO_URL="http://127.0.0.1:3000"

export GOBLIN_API_TOKEN="<SEU_TOKEN_COM_32+_CARACTERES>"
```

> **Nota sobre Plano B local:** Se estiver rodando localmente em `127.0.0.1` com `ALLOW_LOCALHOST_UNAUTH=true` no `.env` do estúdio, o header `Authorization` pode ser omitido. Em nuvem/produção, o token de >= 32 caracteres é obrigatório (fail-closed).

---

## 3. Verificação Rápida de Saúde (Health Check)

```bash
curl -sS "$GOBLIN_STUDIO_URL/api/v1/health" | python3 -m json.tool
```

Critérios esperados:
- `status == "ok"`
- `protected_api_enabled == true`
- `mcp_endpoint == "/mcp"`

---

## 4. Opção A — Testar via API REST (`/api/v1/*`) — Recomendado (0 Tokens Ociosos)

### Passo 4.1 — Listar locações canônicas e conferir suporte multi-andar

```bash
curl -sS "$GOBLIN_STUDIO_URL/api/v1/locations?zone=Z01" \
  -H "Authorization: Bearer $GOBLIN_API_TOKEN" | python3 -m json.tool
```

Verifique na resposta:
- `LOC_SW_BARES` aparece com `"floors_count": 2`.

### Passo 4.2 — Teste 1: Gerar pacote multi-andar canônico (`LOC_SW_BARES` — Bar 2 andares + Estacionamento de Motos)

```bash
curl -sS -X POST "$GOBLIN_STUDIO_URL/api/v1/jobs" \
  -H "Authorization: Bearer $GOBLIN_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "mapa_id": "LOC_SW_BARES",
    "scene_id": "teste_bar_motos_2andares",
    "kit": "z01_osasco_neon",
    "scope": "full_location",
    "framing": "mixed",
    "envelope": { "width": 16, "depth": 12, "height": 3.6 }
  }' | python3 -m json.tool
```

Salve o `jobId` retornado (ex.: `job_xxx`).

### Passo 4.3 — Teste 2: Gerar cenário multi-andar personalizado via IA (`prompt` + `floor_count` + `include_basement`)

```bash
curl -sS -X POST "$GOBLIN_STUDIO_URL/api/v1/jobs" \
  -H "Authorization: Bearer $GOBLIN_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "mapa_id": "CUSTOM_FREE",
    "scene_id": "teste_pub_subsolo_3niveis",
    "kit": "z01_osasco_neon",
    "scope": "full_location",
    "framing": "mixed",
    "envelope": { "width": 18, "depth": 14, "height": 3.6 },
    "floor_count": 2,
    "include_basement": true,
    "prompt": "Bar noir de dois andares com mezanino, escada interna, balcao neon no terreo, estacionamento de motos a ceu aberto na lateral direita e porao clandestino no subsolo Z=-1"
  }' | python3 -m json.tool
```

### Passo 4.4 — Baixar e extrair o `.zip` gerado em pasta temporária de validação

```bash
JOB_ID="<COLOQUE_O_JOB_ID_AQUI>"
mkdir -p /tmp/teste_goblin_scene
curl -sS "$GOBLIN_STUDIO_URL/api/v1/jobs/$JOB_ID/download" \
  -H "Authorization: Bearer $GOBLIN_API_TOKEN" \
  -o /tmp/teste_goblin_scene/pacote.zip

unzip -o /tmp/teste_goblin_scene/pacote.zip -d /tmp/teste_goblin_scene/extracted
```

---

## 5. Opção B — Testar via CLI Python (`tools/goblin_studio_client.py`)

O agente pode baixar o script oficial diretamente do endpoint `/api/v1/agent-guide` ou usar o comando abaixo caso já esteja instalado no repositório `UUH-TAPERA`:

```bash
python3 tools/goblin_studio_client.py generate \
  --mapa-id LOC_SW_BARES \
  --scene-id teste_bar_cli \
  --kit z01_osasco_neon \
  --scope full_location \
  --framing mixed \
  --width 16 --depth 12 --height 3.6 \
  --floors 2 \
  --prompt "Bar de dois andares com mezanino, escada interna e estacionamento de motos na lateral" \
  --unzip-dir /tmp/teste_goblin_cli
```

---

## 6. Opção C — Testar via MCP Remoto Stateless (`POST /mcp`)

Use apenas em subagentes dedicados (para não carregar schemas MCP em turnos comuns):

```bash
curl -sS -X POST "$GOBLIN_STUDIO_URL/mcp" \
  -H "Authorization: Bearer $GOBLIN_API_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "generate_scene_package",
      "arguments": {
        "mapa_id": "LOC_SW_BARES",
        "scene_id": "teste_mcp_bar_2andares",
        "kit": "z01_osasco_neon",
        "scope": "full_location",
        "framing": "mixed",
        "width_m": 16,
        "depth_m": 12,
        "height_m": 3.6,
        "floor_count": 2,
        "include_basement": false,
        "prompt": "Bar de dois andares com mezanino, escada e estacionamento de motos"
      }
    }
  }'
```

---

## 7. Checklist de Validação Automática (O que o Agente Deve Conferir)

Execute apenas em arquivos de texto/metadados (respeitando a política Zero-Token):

1. **Estrutura de arquivos no `.zip` (10 arquivos para escopo com geometria):**
   - `assets/models/kits/<kit>/<scene_id>.glb` (verificar apenas existência e tamanho > 5 KB, **não ler conteúdo**)
   - `assets/textures/cenarios/<kit>/<scene_id>_{albedo,normal,roughness}.png` (verificar apenas existência, **não ler conteúdo**)
   - `assets/materials/cenarios/<kit>/mat_<scene_id>.tres`
   - `scenes/world/modules/<kit>/<scene_id>.tscn`
   - `data/manifests/<scene_id>_manifest.json`
   - `data/cenas/<scene_id>/CENA.MD`
   - `tools/blender_jobs/build_<scene_id>.py`
   - `LICENSES-APPEND.md`

2. **Validação Multi-Andar no `data/manifests/<scene_id>_manifest.json`:**
   - Contém array `"floors"` com 2 ou mais entradas (`level: 0`, `level: 1`, e `level: -1` quando `include_basement: true`).
   - `level: 0` tem `y == 0` e `level: 1` tem `y > 0` (ex.: `3.6`).

3. **Validação Multi-Andar no `data/cenas/<scene_id>/CENA.MD`:**
   - Contém a seção `## 3. Multi-Level Floor Stack` listando todos os pavimentos e suas elevações `Y`.
   - Contém sockets com prefixo de andar `[L0 · ...]` e `[L1 · ...]` (e `[L-1 · ...]` se houver subsolo).
   - Seções numeradas sequencialmente de `## 1.` até `## 7.`.

4. **Validação no `scenes/world/modules/<kit>/<scene_id>.tscn`:**
   - `metadata/floors_count = 2` (ou `3` com subsolo).
   - `Marker3D` sob `Sockets` incluem `metadata/floor_level = 0` e `metadata/floor_level = 1` com coordenadas `Y` compatíveis.

5. **Validação de Segurança (Opcional, recomendada):**
   - Requisição sem `Authorization` em `/api/v1/locations` e `/mcp` deve retornar `401` (fail-closed) em nuvem/produção.
   - `scene_id` inválido (ex.: `"../hack"` ou `"Bar_Maiusculo"`) em `POST /api/v1/jobs` deve retornar `400`.

---

## 8. Prompt Pronto para Colar no Seu Agente

```text
Leia o arquivo MANUAL-AGENTE-GOBLIN-SCENE-STUDIO.MD e execute o roteiro de validação do recurso multi-andar do GOBLIN-SCENE-STUDIO via API REST (/api/v1/health, /api/v1/locations, POST /api/v1/jobs para o bar de 2 andares + estacionamento de motos e para o teste com subsolo Z=-1). Extraia o .zip em /tmp/teste_goblin_scene, respeite estritamente a regra Zero-Token (NÃO leia .glb nem .png), valide o manifest JSON, o CENA.MD e o .tscn conforme a Seção 7, e me entregue um relatório objetivo com PASS/FAIL de cada item.
```
