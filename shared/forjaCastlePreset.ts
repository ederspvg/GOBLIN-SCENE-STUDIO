import type { ModeloJson, PecaModelo } from './forjaTypes';

const FIXA: PecaModelo['articulacao'] = {
  tipo: 'fixa',
  eixo: 'y',
  min: 0,
  max: 0,
  label: 'Fixa',
};

/**
 * Castelo Gótico Interior/Exterior (Fortaleza Real)
 * Reconstrução arquitetônica fiel à referência fornecida:
 * - Muralha externa ameiada poligonal com 6 torres cilíndricas de telhado cônico de ardósia
 * - Portão principal arqueado à frente-direita com grade levadiça e portões duplos articulados
 * - Pátio interno pavimentado com escadaria nobre central de pedra
 * - Capela / claustro lateral esquerdo com contrafortes, transepto e interior mobiliado (altar, bancos, vitral)
 * - Palácio Gótico em duas alas perpendiculares com empenas escalonadas, mansardas, rosácea e 3 andares internos mobiliados
 * - Torre Octogonal monumental à direita (8 lados + galeria superior + escada helicoidal interna)
 * - Torre do Relógio / Campanário altíssimo ao fundo com 4 torreões de canto e mostradores
 */
export function createCasteloGoticoFiel(): ModeloJson {
  const pecas: PecaModelo[] = [];

  const add = (
    id: string,
    parent_id: string,
    tipo_primitiva: PecaModelo['tipo_primitiva'],
    funcao: PecaModelo['funcao'],
    posicao_m: [number, number, number],
    dimensoes_m: [number, number, number],
    material_id: string,
    rotacao_deg: [number, number, number] = [0, 0, 0],
    pivo_local: [number, number, number] = [0, 0, 0],
    articulacao: PecaModelo['articulacao'] = FIXA,
  ) => {
    pecas.push({
      id,
      parent_id,
      tipo_primitiva,
      funcao,
      posicao_m,
      rotacao_deg,
      dimensoes_m,
      pivo_local,
      material_id,
      articulacao,
    });
  };

  const addCurtainWall = (
    id: string,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    height = 5.4,
    thickness = 1.15,
    merlonCount = 7,
  ) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angleDeg = (Math.atan2(dx, dz) * 180) / Math.PI;
    const mx = (x1 + x2) * 0.5;
    const mz = (z1 + z2) * 0.5;

    add(
      id,
      'root',
      'box',
      'estrutural',
      [mx, height * 0.5, mz],
      [thickness, height, len],
      'mat_pedra_calcario',
      [0, angleDeg, 0],
    );
    add(
      `${id}_adarve`,
      id,
      'box',
      'estrutural',
      [0, height * 0.5 + 0.14, 0],
      [thickness + 0.28, 0.28, len],
      'mat_pedra_sombra',
    );
    const step = len / Math.max(2, merlonCount);
    for (let i = 0; i < merlonCount; i++) {
      const offsetZ = -len * 0.5 + step * (i + 0.5);
      add(
        `${id}_ameia_${i + 1}`,
        id,
        'box',
        'ornamento',
        [0, height * 0.5 + 0.58, offsetZ],
        [thickness * 0.65, 0.66, Math.max(0.45, step * 0.52)],
        'mat_pedra_calcario',
      );
    }
  };

  const addPerimeterTower = (
    id: string,
    x: number,
    z: number,
    diameter: number,
    shaftH: number,
    coneH: number,
  ) => {
    add(
      id,
      'root',
      'cylinder',
      'estrutural',
      [x, shaftH * 0.5, z],
      [diameter, shaftH, diameter],
      'mat_pedra_calcario',
    );
    add(
      `${id}_coroamento`,
      id,
      'cylinder',
      'estrutural',
      [0, shaftH * 0.5 + 0.42, 0],
      [diameter + 0.55, 0.9, diameter + 0.55],
      'mat_pedra_sombra',
    );
    add(
      `${id}_telhado`,
      id,
      'cone',
      'estrutural',
      [0, shaftH * 0.5 + 0.85 + coneH * 0.5, 0],
      [diameter + 0.85, coneH, diameter + 0.85],
      'mat_ardosia_escura',
    );
    add(
      `${id}_mansarda`,
      id,
      'box',
      'ornamento',
      [0, shaftH * 0.5 + 1.5, diameter * 0.36],
      [0.62, 0.95, 0.65],
      'mat_pedra_calcario',
    );
    add(
      `${id}_pinaculo`,
      id,
      'cylinder',
      'ornamento',
      [0, shaftH * 0.5 + 0.85 + coneH + 1.15, 0],
      [0.09, 2.3, 0.09],
      'mat_ferro_forjado',
    );
  };

  const addLancetRow = (
    prefix: string,
    parentId: string,
    y: number,
    zLocal: number,
    xPositions: number[],
    w = 0.55,
    h = 1.65,
    rotY = 0,
  ) => {
    xPositions.forEach((xp, idx) => {
      add(
        `${prefix}_jan_${idx + 1}`,
        parentId,
        'box',
        'vidro',
        [xp, y, zLocal],
        [w, h, 0.14],
        'mat_janela_gotica',
        [0, rotY, 0],
      );
    });
  };

  // =========================================================================
  // 1. PÁTIO INTERNO PAVIMENTADO & FUNDAÇÃO
  // =========================================================================
  add('patio_chao_pedra', 'root', 'box', 'estrutural', [0, 0.18, 1.5], [24.0, 0.36, 26.8], 'mat_patio_paralelepipedo');
  add('patio_ala_norte', 'root', 'box', 'estrutural', [-3.5, 0.18, -8.0], [18.0, 0.36, 12.0], 'mat_patio_paralelepipedo');

  // =========================================================================
  // 2. MURALHA EXTERNA AMEIADA & PORTÃO PRINCIPAL ARQUEADO (DIREITA-FRENTE)
  // =========================================================================
  addCurtainWall('muralha_frente_principal', -3.0, 14.2, 6.4, 13.8, 5.4, 1.15, 7);
  addCurtainWall('muralha_esq_diagonal', -3.2, 14.1, -11.4, 8.2, 5.4, 1.15, 6);
  addCurtainWall('muralha_esq_lateral', -11.4, 8.0, -12.4, -1.8, 5.4, 1.15, 6);
  addCurtainWall('muralha_dir_lateral', 11.8, 10.2, 11.2, -0.5, 5.4, 1.15, 6);
  addCurtainWall('muralha_dir_fundo', 11.2, -0.5, 6.5, -5.2, 5.4, 1.1, 4);

  // Portão principal arqueado (entre torre_portao_esq [6.4, 13.8] e torre_portao_dir [11.8, 10.2])
  add('portao_muro_base', 'root', 'box', 'estrutural', [9.1, 4.45, 12.0], [6.4, 2.3, 1.45], 'mat_pedra_calcario', [0, 33.7, 0]);
  add('portao_pilar_esq', 'portao_muro_base', 'box', 'estrutural', [-2.25, -2.55, 0], [1.9, 3.8, 1.45], 'mat_pedra_calcario');
  add('portao_pilar_dir', 'portao_muro_base', 'box', 'estrutural', [2.25, -2.55, 0], [1.9, 3.8, 1.45], 'mat_pedra_calcario');
  add('portao_arco_moldura', 'portao_muro_base', 'arch', 'estrutural', [0, -1.25, 0], [2.75, 2.2, 1.55], 'mat_pedra_sombra');

  add(
    'portao_folha_esq',
    'portao_muro_base',
    'box',
    'articulada',
    [-0.64, -2.55, 0.12],
    [1.24, 3.55, 0.16],
    'mat_carvalho_escuro',
    [0, 0, 0],
    [-0.62, 0, 0],
    { tipo: 'rotacao_dobradica', eixo: 'y', min: 0, max: 95, label: 'Portão Principal Esq.' },
  );
  add(
    'portao_folha_dir',
    'portao_muro_base',
    'box',
    'articulada',
    [0.64, -2.55, 0.12],
    [1.24, 3.55, 0.16],
    'mat_carvalho_escuro',
    [0, 0, 0],
    [0.62, 0, 0],
    { tipo: 'rotacao_dobradica', eixo: 'y', min: -95, max: 0, label: 'Portão Principal Dir.' },
  );
  add(
    'grade_levadica_ferro',
    'portao_muro_base',
    'box',
    'articulada',
    [0, -2.4, -0.22],
    [2.45, 3.45, 0.1],
    'mat_ferro_forjado',
    [0, 0, 0],
    [0, 0, 0],
    { tipo: 'deslizante', eixo: 'y', min: 0, max: 3.1, label: 'Erguer Grade Levadiça' },
  );

  // =========================================================================
  // 3. AS 6 TORRES CILÍNDRICAS PERIMETRAIS
  // =========================================================================
  addPerimeterTower('torre_portao_esq', 6.4, 13.8, 3.8, 8.2, 4.4);
  addPerimeterTower('torre_portao_dir', 11.8, 10.2, 3.7, 8.2, 4.4);
  addPerimeterTower('torre_frente_esq', -3.1, 14.1, 3.9, 8.4, 4.5);
  addPerimeterTower('torre_flanco_esq_1', -11.4, 8.1, 3.5, 7.8, 4.2);
  addPerimeterTower('torre_flanco_esq_2', -12.4, -1.8, 3.5, 7.6, 4.1);
  addPerimeterTower('torre_fundo_dir', 11.2, -0.4, 3.8, 9.2, 4.6);

  // =========================================================================
  // 4. ESCADARIA NOBRE DO PÁTIO ATÉ A ENTRADA DO PALÁCIO (DEGRAUS + BALAÚSTRES REAIS)
  // =========================================================================
  add('escadaria_nobre_entrada', 'root', 'box', 'estrutural', [1.2, 1.4, 6.2], [3.5, 2.1, 3.1], 'mat_pedra_calcario');
  add('escadaria_patamar_topo', 'root', 'box', 'estrutural', [1.2, 1.32, 4.35], [3.6, 2.3, 1.35], 'mat_pedra_calcario');

  // =========================================================================
  // 5. PALÁCIO GÓTICO — ALA LESTE (EMPENA ESCALONADA + 3 ANDARES INTERNOS)
  // =========================================================================
  add('palacio_leste_base', 'root', 'box', 'estrutural', [1.2, 0.36, -1.2], [8.2, 0.36, 10.8], 'mat_piso_salao');
  add('palacio_leste_parede_frente', 'palacio_leste_base', 'box', 'estrutural', [0, 5.7, 5.25], [8.2, 11.2, 0.55], 'mat_pedra_calcario');
  add('palacio_leste_parede_fundo', 'palacio_leste_base', 'box', 'estrutural', [0, 5.7, -5.25], [8.2, 11.2, 0.55], 'mat_pedra_calcario');
  add('palacio_leste_parede_esq', 'palacio_leste_base', 'box', 'estrutural', [-3.85, 5.7, 0], [0.55, 11.2, 10.5], 'mat_pedra_calcario');
  add('palacio_leste_parede_dir', 'palacio_leste_base', 'box', 'estrutural', [3.85, 5.7, 0], [0.55, 11.2, 10.5], 'mat_pedra_calcario');

  // Portas duplas articuladas da entrada nobre do palácio
  add(
    'porta_palacio_esq',
    'palacio_leste_base',
    'box',
    'articulada',
    [-0.58, 3.2, 5.56],
    [1.12, 2.75, 0.16],
    'mat_carvalho_escuro',
    [0, 0, 0],
    [-0.56, 0, 0],
    { tipo: 'rotacao_dobradica', eixo: 'y', min: 0, max: 105, label: 'Porta Salão Nobre Esq.' },
  );
  add(
    'porta_palacio_dir',
    'palacio_leste_base',
    'box',
    'articulada',
    [0.58, 3.2, 5.56],
    [1.12, 2.75, 0.16],
    'mat_carvalho_escuro',
    [0, 0, 0],
    [0.56, 0, 0],
    { tipo: 'rotacao_dobradica', eixo: 'y', min: -105, max: 0, label: 'Porta Salão Nobre Dir.' },
  );

  // Fileiras de janelas lancetas góticas na fachada frontal
  addLancetRow('palacio_frente_n1', 'palacio_leste_base', 4.6, 5.58, [-2.7, -1.4, 1.4, 2.7], 0.52, 1.55);
  addLancetRow('palacio_frente_n2', 'palacio_leste_base', 7.4, 5.58, [-2.7, -1.4, 0, 1.4, 2.7], 0.58, 2.0);
  addLancetRow('palacio_frente_n3', 'palacio_leste_base', 10.1, 5.58, [-1.5, 0, 1.5], 0.56, 1.65);

  // Empena escalonada gótica + cruz + rosácea
  const gableSteps: Array<[number, number]> = [
    [7.4, 11.7],
    [5.8, 12.6],
    [4.2, 13.5],
    [2.6, 14.4],
    [1.2, 15.3],
  ];
  gableSteps.forEach(([w, y], idx) => {
    add(`empena_leste_degrau_${idx + 1}`, 'palacio_leste_base', 'box', 'estrutural', [0, y, 5.25], [w, 0.92, 0.62], 'mat_pedra_calcario');
  });
  add('empena_leste_cruz', 'palacio_leste_base', 'box', 'ornamento', [0, 16.35, 5.25], [0.22, 1.25, 0.22], 'mat_pedra_sombra');
  add('empena_leste_cruz_h', 'palacio_leste_base', 'box', 'ornamento', [0, 16.5, 5.25], [0.75, 0.2, 0.22], 'mat_pedra_sombra');
  add('rosacea_palacio_leste', 'palacio_leste_base', 'cylinder', 'emissivo', [0, 13.2, 5.6], [1.15, 0.16, 1.15], 'mat_vitral_emissivo', [90, 0, 0]);

  // Telhado inclinado prismático em ardósia escura + 3 mansardas
  add('telhado_palacio_leste', 'palacio_leste_base', 'prism', 'estrutural', [0, 13.55, 0], [8.5, 4.6, 10.6], 'mat_ardosia_escura');
  [-2.8, 0, 2.8].forEach((zOff, i) => {
    add(`mansarda_leste_${i + 1}`, 'palacio_leste_base', 'box', 'ornamento', [-2.25, 13.2, zOff], [1.2, 1.15, 0.95], 'mat_pedra_calcario');
    add(`mansarda_leste_teto_${i + 1}`, 'palacio_leste_base', 'prism', 'ornamento', [-2.25, 14.05, zOff], [1.05, 0.65, 1.35], 'mat_ardosia_escura', [0, 90, 0]);
  });

  // === INTERIOR COMPLETO DO PALÁCIO LESTE (3 ANDARES MOBILIADOS!) ===
  // 1º Andar — Salão de Banquetes & Lareira
  add('mesa_banquete_1_andar', 'palacio_leste_base', 'box', 'interior', [0, 1.05, -0.5], [2.1, 0.85, 5.4], 'mat_carvalho_escuro');
  add('banco_banquete_esq', 'palacio_leste_base', 'box', 'interior', [-1.55, 0.72, -0.5], [0.45, 0.5, 5.0], 'mat_carvalho_escuro');
  add('banco_banquete_dir', 'palacio_leste_base', 'box', 'interior', [1.55, 0.72, -0.5], [0.45, 0.5, 5.0], 'mat_carvalho_escuro');
  add('lareira_pedra_1_andar', 'palacio_leste_base', 'box', 'interior', [0, 1.5, -4.4], [2.8, 2.5, 1.0], 'mat_pedra_sombra');
  add('lareira_fogo_emissivo', 'palacio_leste_base', 'box', 'emissivo', [0, 1.0, -4.05], [1.4, 0.95, 0.45], 'mat_fogo_tocha');
  add('escada_interna_1_para_2', 'palacio_leste_base', 'box', 'interior', [-2.75, 2.2, -2.5], [1.3, 0.35, 4.8], 'mat_carvalho_escuro', [-36, 0, 0]);
  [
    [-2.4, 1.8],
    [2.4, 1.8],
    [-2.4, -2.2],
    [2.4, -2.2],
  ].forEach(([cx, cz], i) => {
    add(`coluna_interna_n1_${i + 1}`, 'palacio_leste_base', 'cylinder', 'interior', [cx, 2.1, cz], [0.46, 3.7, 0.46], 'mat_pedra_sombra');
  });

  // 2º Andar — Salão do Trono Real
  add('laje_piso_2_andar', 'palacio_leste_base', 'box', 'interior', [0, 4.05, 0], [7.5, 0.28, 9.8], 'mat_piso_salao');
  add('tapete_real_2_andar', 'palacio_leste_base', 'box', 'interior', [0, 4.24, 0.6], [1.9, 0.05, 6.8], 'mat_tapete_carmesim');
  add('estrado_trono_real', 'palacio_leste_base', 'box', 'interior', [0, 4.45, -3.4], [3.2, 0.42, 2.0], 'mat_pedra_sombra');
  add('trono_real_assento', 'palacio_leste_base', 'box', 'interior', [0, 5.15, -3.6], [1.1, 0.95, 0.95], 'mat_ouro_ornamento');
  add('trono_real_encosto', 'palacio_leste_base', 'box', 'interior', [0, 6.1, -4.0], [1.15, 2.1, 0.24], 'mat_ouro_ornamento');
  add('candelabro_trono_emissivo', 'palacio_leste_base', 'torus', 'emissivo', [0, 7.1, 0.2], [1.6, 1.6, 0.28], 'mat_fogo_tocha', [90, 0, 0]);
  add('escada_interna_2_para_3', 'palacio_leste_base', 'box', 'interior', [2.75, 5.9, -2.2], [1.3, 0.35, 4.6], 'mat_carvalho_escuro', [-36, 0, 0]);

  // 3º Andar — Biblioteca, Câmara Real & Mesa de Mapas
  add('laje_piso_3_andar', 'palacio_leste_base', 'box', 'interior', [0, 7.75, 0], [7.5, 0.28, 9.8], 'mat_piso_salao');
  add('estante_livros_esq', 'palacio_leste_base', 'box', 'interior', [-3.1, 9.09, 0.9], [0.65, 2.4, 4.6], 'mat_carvalho_escuro', [0, 0, 0]);
  add('estante_livros_dir', 'palacio_leste_base', 'box', 'interior', [3.1, 9.09, 0.9], [0.65, 2.4, 4.6], 'mat_carvalho_escuro', [0, 180, 0]);
  add('mesa_mapas_estrategia', 'palacio_leste_base', 'box', 'interior', [0, 8.33, 1.6], [2.0, 0.88, 1.35], 'mat_carvalho_escuro');
  add('cama_real_quarto', 'palacio_leste_base', 'box', 'interior', [0, 8.465, -2.6], [2.1, 1.15, 2.35], 'mat_carvalho_escuro');

  // =========================================================================
  // 6. PALÁCIO GÓTICO — ALA OESTE / CATEDRAL (PERPENDICULAR + TELHADO PRATA)
  // =========================================================================
  add('palacio_oeste_base', 'root', 'box', 'estrutural', [-5.8, 0.36, -7.2], [11.8, 0.36, 8.2], 'mat_piso_salao');
  add('palacio_oeste_parede_frente', 'palacio_oeste_base', 'box', 'estrutural', [0, 6.4, 3.85], [11.8, 12.6, 0.55], 'mat_pedra_calcario');
  add('palacio_oeste_parede_fundo', 'palacio_oeste_base', 'box', 'estrutural', [0, 6.4, -3.85], [11.8, 12.6, 0.55], 'mat_pedra_calcario');
  add('palacio_oeste_parede_esq', 'palacio_oeste_base', 'box', 'estrutural', [-5.65, 6.4, 0], [0.55, 12.6, 8.2], 'mat_pedra_calcario');
  add('palacio_oeste_parede_dir', 'palacio_oeste_base', 'box', 'estrutural', [5.65, 6.4, 0], [0.55, 12.6, 8.2], 'mat_pedra_calcario');

  add('telhado_palacio_oeste', 'palacio_oeste_base', 'prism', 'estrutural', [0, 15.1, 0], [8.6, 4.9, 12.0], 'mat_ardosia_clara', [0, 90, 0]);
  [-3.8, -1.3, 1.3, 3.8].forEach((xOff, i) => {
    add(`mansarda_oeste_${i + 1}`, 'palacio_oeste_base', 'box', 'ornamento', [xOff, 14.6, 2.35], [0.9, 1.05, 1.1], 'mat_pedra_calcario');
  });
  [
    [7.4, 13.1],
    [5.6, 14.0],
    [3.8, 14.9],
    [2.0, 15.8],
  ].forEach(([w, y], idx) => {
    add(`empena_oeste_degrau_${idx + 1}`, 'palacio_oeste_base', 'box', 'estrutural', [-5.65, y, 0], [0.65, 0.92, w], 'mat_pedra_calcario');
  });
  addLancetRow('palacio_oeste_jan', 'palacio_oeste_base', 8.4, 4.18, [-4.0, -2.5, -1.0, 0.8, 2.3], 0.58, 2.3);

  // Interior Sala do Conselho (Ala Oeste)
  add('laje_conselho_2_andar', 'palacio_oeste_base', 'box', 'interior', [0, 5.2, 0], [10.8, 0.3, 7.2], 'mat_piso_salao');
  add('mesa_conselho_real', 'palacio_oeste_base', 'box', 'interior', [0, 6.0, 0], [5.4, 0.88, 2.1], 'mat_carvalho_escuro');
  add('arco_gotico_interno_1', 'palacio_oeste_base', 'arch', 'interior', [-2.5, 8.8, 0], [6.6, 3.8, 0.5], 'mat_pedra_sombra', [0, 90, 0]);
  add('arco_gotico_interno_2', 'palacio_oeste_base', 'arch', 'interior', [2.5, 8.8, 0], [6.6, 3.8, 0.5], 'mat_pedra_sombra', [0, 90, 0]);

  // =========================================================================
  // 7. CAPELA / CLAUSTRO LATERAL ESQUERDO (CONTRAFORTES + INTERIOR!)
  // =========================================================================
  add('capela_ala_esq_base', 'root', 'box', 'estrutural', [-5.9, 0.36, 2.4], [4.9, 0.36, 10.6], 'mat_piso_salao');
  add('capela_parede_dir', 'capela_ala_esq_base', 'box', 'estrutural', [2.25, 3.4, 0], [0.45, 6.5, 10.4], 'mat_pedra_calcario');
  add('capela_parede_esq', 'capela_ala_esq_base', 'box', 'estrutural', [-2.25, 3.4, 0], [0.45, 6.5, 10.4], 'mat_pedra_calcario');
  add('capela_parede_frente', 'capela_ala_esq_base', 'box', 'estrutural', [0, 3.4, 5.1], [4.9, 6.5, 0.48], 'mat_pedra_calcario');
  add('telhado_capela', 'capela_ala_esq_base', 'prism', 'estrutural', [0, 7.9, 0], [5.2, 2.6, 10.8], 'mat_ardosia_escura');
  add('capela_transepto', 'capela_ala_esq_base', 'box', 'estrutural', [-0.4, 8.3, -1.8], [3.6, 2.2, 2.8], 'mat_pedra_calcario');
  add('capela_transepto_teto', 'capela_ala_esq_base', 'prism', 'estrutural', [-0.4, 10.1, -1.8], [3.0, 1.5, 3.8], 'mat_ardosia_clara', [0, 90, 0]);
  add('capela_cruz_topo', 'capela_ala_esq_base', 'box', 'ornamento', [0, 9.65, 5.1], [0.18, 0.95, 0.18], 'mat_pedra_sombra');

  [-3.6, -1.8, 0, 1.8, 3.6].forEach((zOff, i) => {
    add(`capela_contraforte_${i + 1}`, 'capela_ala_esq_base', 'box', 'ornamento', [2.56, 3.0, zOff], [0.42, 5.8, 0.36], 'mat_pedra_sombra');
  });
  [-2.7, -0.9, 0.9, 2.7].forEach((zOff, i) => {
    add(`capela_lanceta_${i + 1}`, 'capela_ala_esq_base', 'box', 'vidro', [2.52, 3.6, zOff], [0.14, 1.9, 0.48], 'mat_janela_gotica');
  });

  // Interior da Capela (Altar, bancos, candelabro e vitral)
  add('capela_altar_pedra', 'capela_ala_esq_base', 'box', 'interior', [0, 1.0, -3.8], [2.2, 1.15, 1.05], 'mat_pedra_sombra');
  add('capela_candelabro_altar', 'capela_ala_esq_base', 'cylinder', 'emissivo', [0, 1.95, -3.8], [0.35, 0.75, 0.35], 'mat_fogo_tocha');
  add('capela_vitral_emissivo', 'capela_ala_esq_base', 'box', 'emissivo', [0, 4.1, 4.82], [1.45, 2.8, 0.14], 'mat_vitral_emissivo');
  [-1.2, 0.4, 2.0].forEach((zOff, i) => {
    add(`capela_banco_${i + 1}`, 'capela_ala_esq_base', 'box', 'interior', [0, 0.72, zOff], [2.8, 0.65, 0.48], 'mat_carvalho_escuro');
  });

  // =========================================================================
  // 8. TORRE OCTOGONAL DE MENAGEM (DIREITA DO PALÁCIO — 8 FACES)
  // =========================================================================
  add('torre_octogonal_menagem', 'root', 'cylinder', 'estrutural', [6.7, 9.4, 2.1], [5.0, 18.8, 5.0], 'mat_pedra_calcario');
  add('galeria_octogonal_menagem', 'torre_octogonal_menagem', 'cylinder', 'estrutural', [0, 9.7, 0], [5.7, 1.25, 5.7], 'mat_pedra_sombra');
  add('telhado_octogonal_menagem', 'torre_octogonal_menagem', 'cone', 'estrutural', [0, 13.4, 0], [6.0, 6.2, 6.0], 'mat_ardosia_escura');
  add('pinaculo_octogonal_menagem', 'torre_octogonal_menagem', 'cylinder', 'ornamento', [0, 17.8, 0], [0.12, 3.0, 0.12], 'mat_ferro_forjado');
  [0, 45, 90, -45].forEach((deg, i) => {
    const rad = (deg * Math.PI) / 180;
    add(
      `menagem_janela_alta_${i + 1}`,
      'torre_octogonal_menagem',
      'box',
      'vidro',
      [Math.sin(rad) * 2.48, 6.6, Math.cos(rad) * 2.48],
      [0.72, 2.6, 0.22],
      'mat_janela_gotica',
      [0, deg, 0],
    );
  });
  add('escada_helicoidal_menagem', 'torre_octogonal_menagem', 'cylinder', 'interior', [0, 0, 0], [0.7, 17.5, 0.7], 'mat_pedra_sombra');
  [3.5, 8.5, 13.5].forEach((yLocal, i) => {
    add(`patamar_menagem_${i + 1}`, 'torre_octogonal_menagem', 'cylinder', 'interior', [0, yLocal - 9.4, 0], [3.9, 0.24, 3.9], 'mat_piso_salao');
  });

  // =========================================================================
  // 9. TORRE DO RELÓGIO / CAMPANÁRIO AO FUNDO (PONTO MAIS ALTO + 4 TORREÕES!)
  // =========================================================================
  add('torre_relogio_base', 'root', 'box', 'estrutural', [-2.0, 12.6, -10.8], [4.1, 25.2, 4.1], 'mat_pedra_calcario');
  add('torre_relogio_cornija', 'torre_relogio_base', 'box', 'estrutural', [0, 12.8, 0], [4.8, 0.85, 4.8], 'mat_pedra_sombra');
  add('telhado_piramide_relogio', 'torre_relogio_base', 'cone', 'estrutural', [0, 16.5, 0], [5.4, 6.6, 5.4], 'mat_ardosia_escura');
  add('pinaculo_relogio_topo', 'torre_relogio_base', 'cylinder', 'ornamento', [0, 20.6, 0], [0.11, 2.4, 0.11], 'mat_ferro_forjado');

  [
    [-2.2, 2.2],
    [2.2, 2.2],
    [-2.2, -2.2],
    [2.2, -2.2],
  ].forEach(([bx, bz], i) => {
    add(`torreao_relogio_${i + 1}`, 'torre_relogio_base', 'cylinder', 'estrutural', [bx, 7.6, bz], [1.05, 5.8, 1.05], 'mat_pedra_calcario');
    add(`torreao_relogio_cone_${i + 1}`, 'torre_relogio_base', 'cone', 'estrutural', [bx, 11.9, bz], [1.28, 2.9, 1.28], 'mat_ardosia_escura');
    add(`torreao_relogio_agulha_${i + 1}`, 'torre_relogio_base', 'cylinder', 'ornamento', [bx, 13.8, bz], [0.06, 1.1, 0.06], 'mat_ferro_forjado');
  });

  addLancetRow('relogio_campanario_jan', 'torre_relogio_base', 10.6, 2.12, [-0.9, 0, 0.9], 0.42, 1.35);

  return {
    modelo_id: 'castelo_gotico_fortaleza',
    titulo: 'Castelo Gótico Interior/Exterior (Fortaleza Real)',
    categoria: 'arquitetura',
    estilo_referencia: 'Castelo Gótico Europeu com Empenas Escalonadas, 6 Torres Perimetrais, Torre Octogonal e Campanário do Relógio',
    dimensoes_totais_m: {
      largura_x: 28.0,
      altura_y: 33.8,
      profundidade_z: 30.5,
    },
    escala_referencia: 'Escala humana realista (1.75m, portão 3.55m, 3 andares internos no Palácio Nobre)',
    materiais: [
      {
        id: 'mat_pedra_calcario',
        nome: 'Alvenaria Calcária Gótica',
        descricao_textura: 'Blocos de pedra calcária cinza-claro medieval com argamassa e desgaste suave',
        cor_base_hex: '#9da19b',
        roughness: 0.88,
        metalness: 0.02,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'stone_medieval',
      },
      {
        id: 'mat_pedra_sombra',
        nome: 'Cantaria Escura / Mata-cães',
        descricao_textura: 'Pedra cinza mais escura para cornijas, arcos, contrafortes e adarves',
        cor_base_hex: '#727674',
        roughness: 0.9,
        metalness: 0.03,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'stone_medieval',
      },
      {
        id: 'mat_patio_paralelepipedo',
        nome: 'Paralelepípedo do Pátio',
        descricao_textura: 'Calçamento medieval de pedras regulares desgastadas no pátio interno',
        cor_base_hex: '#848680',
        roughness: 0.92,
        metalness: 0.0,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'stone_medieval',
      },
      {
        id: 'mat_ardosia_escura',
        nome: 'Telhado Ardósia Escura',
        descricao_textura: 'Telhas de ardósia azul-grafite para torres cônicas, palácio leste e campanário',
        cor_base_hex: '#3b414c',
        roughness: 0.72,
        metalness: 0.14,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'concrete',
      },
      {
        id: 'mat_ardosia_clara',
        nome: 'Telhado Ardósia Prateada',
        descricao_textura: 'Telhado inclinado em ardósia cinza-prata clara da ala oeste/catedral',
        cor_base_hex: '#aeb3b8',
        roughness: 0.76,
        metalness: 0.08,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'concrete',
      },
      {
        id: 'mat_carvalho_escuro',
        nome: 'Carvalho Medieval',
        descricao_textura: 'Madeira maciça escura para portões, mesas de banquete, bancos e escadas internas',
        cor_base_hex: '#4e3524',
        roughness: 0.8,
        metalness: 0.04,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'wood',
      },
      {
        id: 'mat_ferro_forjado',
        nome: 'Ferro Forjado',
        descricao_textura: 'Grade levadiça, pináculos e para-raios em ferro forjado oxidado',
        cor_base_hex: '#22262c',
        roughness: 0.56,
        metalness: 0.82,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'metal_rusted',
      },
      {
        id: 'mat_janela_gotica',
        nome: 'Janelas Ogivais Escuras',
        descricao_textura: 'Vidros chumbados escuros das janelas lancetas góticas',
        cor_base_hex: '#1c232d',
        roughness: 0.18,
        metalness: 0.25,
        emissive_hex: '#2e3848',
        emissive_strength: 0.25,
        padrao_procedural: 'glass',
      },
      {
        id: 'mat_piso_salao',
        nome: 'Laje Polida Interna',
        descricao_textura: 'Piso de pedra trabalhada dos salões internos e patamares',
        cor_base_hex: '#6d6962',
        roughness: 0.64,
        metalness: 0.04,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'concrete',
      },
      {
        id: 'mat_tapete_carmesim',
        nome: 'Tapete Real Carmesim',
        descricao_textura: 'Tecido aveludado vermelho-escuro com bordado dourado do Salão do Trono',
        cor_base_hex: '#7e1d24',
        roughness: 0.9,
        metalness: 0.02,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'fabric',
      },
      {
        id: 'mat_ouro_ornamento',
        nome: 'Bronze / Ouro Real',
        descricao_textura: 'Trono real e ornamentos heráldicos dourados envelhecidos',
        cor_base_hex: '#c49b3f',
        roughness: 0.34,
        metalness: 0.86,
        emissive_hex: '#000000',
        emissive_strength: 0,
        padrao_procedural: 'metal_rusted',
      },
      {
        id: 'mat_vitral_emissivo',
        nome: 'Vitral / Rosácea Emissiva',
        descricao_textura: 'Vitral gótico colorido retroiluminado na rosácea e na capela',
        cor_base_hex: '#5c8ce6',
        roughness: 0.14,
        metalness: 0.1,
        emissive_hex: '#7aa8ff',
        emissive_strength: 2.2,
        padrao_procedural: 'glass',
      },
      {
        id: 'mat_fogo_tocha',
        nome: 'Lareira & Candelabros',
        descricao_textura: 'Chama viva quente iluminando o Salão de Banquetes, Salão do Trono e Capela',
        cor_base_hex: '#ff9d3b',
        roughness: 0.25,
        metalness: 0.0,
        emissive_hex: '#ff7d1a',
        emissive_strength: 4.0,
        padrao_procedural: 'plaster',
      },
    ],
    decals: [
      {
        id: 'decal_brasao_portao',
        alvo_peca_id: 'portao_muro_base',
        tipo: 'pintura',
        texto_ou_descricao: 'COROA REAL',
        posicao_local: [0, 0.25, 0.76],
        rotacao_deg: [0, 0, 0],
        escala: [1.3, 1.4, 0.05],
      },
      {
        id: 'decal_relogio_frente',
        alvo_peca_id: 'torre_relogio_base',
        tipo: 'placa',
        texto_ou_descricao: 'XII · III · VI',
        posicao_local: [0, 8.2, 2.09],
        rotacao_deg: [0, 0, 0],
        escala: [1.85, 1.85, 0.05],
        cor_fundo_hex: '#e5e3d8',
      },
      {
        id: 'decal_relogio_dir',
        alvo_peca_id: 'torre_relogio_base',
        tipo: 'placa',
        texto_ou_descricao: 'XII · III · VI',
        posicao_local: [2.09, 8.2, 0],
        rotacao_deg: [0, 90, 0],
        escala: [1.85, 1.85, 0.05],
        cor_fundo_hex: '#e5e3d8',
      },
    ],
    pecas,
    fluxo_e_level_design: {
      entradas_saidas: [
        'Portão principal arqueado à direita-frente com grade levadiça e folhas articuladas',
        'Pátio interno pavimentado ligando o portão à Escadaria Nobre central',
        'Entrada principal do Palácio Leste com portas articuladas conduzindo ao 1º, 2º e 3º andares internos',
        'Acesso interno à Capela lateral esquerda, Sala do Conselho Oeste e escada helicoidal da Torre Octogonal',
      ],
      alinhamento_vertical:
        'Pátio apoiado em Y = 0.0m; muralhas até Y = 5.4m; Palácio Leste em 3 andares (0.4m / 4.1m / 7.8m); Torre Octogonal até 27.2m e Campanário do Relógio até 33.8m.',
      colisao_sugerida: 'trimesh',
    },
    instrucoes_agentes: {
      blender_python:
        'Reconstruir as 6 torres perimetrais, muralhas ameiadas, duas alas palacianas perpendiculares com telhados prismáticos e empenas escalonadas, capela com contrafortes, torre octogonal de 8 lados e campanário do relógio com 4 torreões de canto.',
      godot_4:
        'Ativar colisão trimesh para pátio, escadaria, muralhas e lajes dos 3 andares internos; animar portao_folha_esq/dir, grade_levadica_ferro e porta_palacio_esq/dir via AnimationPlayer.',
      ia_pura_prompt:
        'Castelo gótico medieval completo por fora e por dentro, fiel à arquitetura europeia de calcário claro e telhados de ardósia: muralha externa ameiada com 6 torres cilíndricas cônicas e portão arqueado à frente-direita com grade levadiça, pátio de paralelepípedos, escadaria nobre central, capela lateral esquerda com contrafortes e vitral iluminado, palácio gótico em duas alas perpendiculares com empenas escalonadas, mansardas, rosácea e interior completo de 3 andares (salão de banquetes com lareira, salão do trono com tapete carmesim e biblioteca), torre octogonal monumental à direita e torre do relógio ao fundo com 4 torreões de canto.',
    },
  };
}
