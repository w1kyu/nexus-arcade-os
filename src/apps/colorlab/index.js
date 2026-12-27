// @ts-check
import { checkDocument } from '../../ui/document.js';
import { h, icon } from '../../ui/dom.js';
import {
  apcaContrast,
  contrastRatio,
  extractKMeansColors,
  generatePalette,
  parseColor,
  relativeLuminance,
  rgbToCmyk,
  rgbToHex,
  rgbToHsl,
  rgbToHsv,
  rgbToOklch,
  simulateColorBlindness,
} from './color-math.js';
import './styles.css';

/** @type {import('../../kernel/types').AppModule['mount']} */
export async function mount(container, ctx, args = {}) {
  const t = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ v = {}) => ctx.i18n.t(k, v);
  /** @type {[number, number, number]} */
  let currentRgb = args.restoredState?.rgb ?? [66, 133, 244]; // Google Blue default

  async function copy(/** @type {string} */ text) {
    try {
      await navigator.clipboard.writeText(text);
      ctx.notify({ title: t('converter.copied'), level: 'info' });
    } catch (error) {
      ctx.log.warn('Could not copy', error);
      ctx.notify({ title: t('converter.copyFailed'), level: 'error' });
    }
  }

  const root = h('div', { class: 'nx-colorlab-app' });

  // Tabs nav
  const nav = h('nav', { class: 'nx-colorlab-nav' });
  const tabKeys = ['converter', 'palette', 'contrast', 'blindness', 'gradient', 'image'];
  /** @type {Record<string, HTMLButtonElement>} */
  const tabBtns = {};
  /** @type {Record<string, HTMLElement>} */
  const tabPanes = {};

  const content = h('div', { class: 'nx-colorlab-content' });

  for (const key of tabKeys) {
    const btn = h(
      'button',
      { class: 'nx-btn is-sm is-ghost', 'aria-pressed': String(key === 'converter') },
      t(`tabs.${key}`),
    );
    tabBtns[key] = btn;
    btn.addEventListener('click', () => switchTab(key));
    nav.append(btn);

    const pane = h('div', { class: 'nx-colorlab-tab-pane' });
    if (key !== 'converter') pane.hidden = true;
    tabPanes[key] = pane;
    content.append(pane);
  }

  root.append(nav, content);
  container.append(root);

  function switchTab(/** @type {string} */ target) {
    for (const k of tabKeys) {
      tabBtns[k].setAttribute('aria-pressed', String(k === target));
      tabPanes[k].hidden = k !== target;
    }
  }

  // ─── TAB 1: Converter & Picker ─────────────────────────────────────
  const convPane = tabPanes.converter;
  const convGrid = h('div', { class: 'nx-colorlab-grid-2' });

  // Picker card
  const pickerCard = h('div', { class: 'nx-colorlab-card' });
  const pickerTitle = h(
    'div',
    { class: 'nx-colorlab-card-title' },
    icon('palette', { size: 16 }),
    t('converter.pickerTitle'),
  );

  const previewBox = h('div', { class: 'nx-colorlab-preview-box' });
  const nativeColorInput = h('input', {
    'aria-label': t('converter.pickerTitle'),
    type: 'color',
    value: '#4285f4',
    style: 'width: 100%; height: 38px; cursor: pointer;',
  });

  // Sliders
  const rSlider = h('input', {
    'aria-label': ctx.i18n.t('converter.red'),
    type: 'range',
    min: '0',
    max: '255',
    value: '66',
  });
  const gSlider = h('input', {
    'aria-label': ctx.i18n.t('converter.green'),
    type: 'range',
    min: '0',
    max: '255',
    value: '133',
  });
  const bSlider = h('input', {
    'aria-label': ctx.i18n.t('converter.blue'),
    type: 'range',
    min: '0',
    max: '255',
    value: '244',
  });

  const rVal = h('span', { class: 'nx-colorlab-slider-val' }, '66');
  const gVal = h('span', { class: 'nx-colorlab-slider-val' }, '133');
  const bVal = h('span', { class: 'nx-colorlab-slider-val' }, '244');

  const sliderGroup = h(
    'div',
    { style: 'display: flex; flex-direction: column; gap: 8px;' },
    h('div', { class: 'nx-colorlab-slider-row' }, h('span', { class: 'nx-colorlab-slider-label' }, 'R'), rSlider, rVal),
    h('div', { class: 'nx-colorlab-slider-row' }, h('span', { class: 'nx-colorlab-slider-label' }, 'G'), gSlider, gVal),
    h('div', { class: 'nx-colorlab-slider-row' }, h('span', { class: 'nx-colorlab-slider-label' }, 'B'), bSlider, bVal),
  );

  const pickerActions = h('div', { style: 'display: flex; gap: 8px; flex-wrap: wrap;' });
  const useAccentBtn = h(
    'button',
    { class: 'nx-btn is-sm is-primary' },
    icon('sparkles', { size: 14 }),
    t('converter.useAccent'),
  );
  pickerActions.append(useAccentBtn);

  // EyeDropper API where supported
  // @ts-ignore
  if (typeof window !== 'undefined' && 'EyeDropper' in window) {
    const eyeBtn = h(
      'button',
      { class: 'nx-btn is-sm is-ghost' },
      icon('eye', { size: 14 }),
      t('converter.eyedropper'),
    );
    eyeBtn.addEventListener('click', async () => {
      try {
        // @ts-ignore
        const dropper = new window.EyeDropper();
        const res = await dropper.open();
        if (res?.sRGBHex) {
          updateFromColorString(res.sRGBHex);
        }
      } catch {
        // cancelled
      }
    });
    pickerActions.append(eyeBtn);
  }

  pickerCard.append(pickerTitle, previewBox, nativeColorInput, sliderGroup, pickerActions);

  // Formats card
  const formatsCard = h('div', { class: 'nx-colorlab-card' });
  const formatsTitle = h(
    'div',
    { class: 'nx-colorlab-card-title' },
    icon('sliders', { size: 16 }),
    t('converter.valuesTitle'),
  );

  /** @type {Record<string, HTMLInputElement>} */
  const formatInputs = {};
  const formatNames = ['HEX', 'RGB', 'HSL', 'HSV', 'CMYK', 'OKLCH'];

  const formatList = h('div', { style: 'display: flex; flex-direction: column; gap: 8px;' });
  for (const f of formatNames) {
    // parseColor() reads HEX, RGB and HSL; the other formats are only shown.
    const readonly = !['HEX', 'RGB', 'HSL'].includes(f);
    const inp = h('input', { class: 'nx-colorlab-format', spellcheck: 'false', 'aria-label': f, readonly });
    formatInputs[f] = inp;

    const copyBtn = h(
      'button',
      { class: 'nx-btn is-sm is-ghost', title: t('converter.copy') },
      icon('copy', { size: 14 }),
    );
    copyBtn.addEventListener('click', async () => {
      await copy(inp.value);
    });

    inp.addEventListener('change', () => {
      updateFromColorString(inp.value);
    });

    formatList.append(
      h('div', { class: 'nx-colorlab-format-row' }, h('span', { class: 'nx-colorlab-format-label' }, f), inp, copyBtn),
    );
  }

  formatsCard.append(formatsTitle, formatList);
  convGrid.append(pickerCard, formatsCard);
  convPane.append(convGrid);

  function updateColorUI() {
    ctx.window?.stateChanged();
    const [r, g, b] = currentRgb;
    const hex = rgbToHex(r, g, b);
    const [hVal, sVal, lVal] = rgbToHsl(r, g, b);
    const [hsvH, hsvS, hsvV] = rgbToHsv(r, g, b);
    const [cVal, mVal, yVal, kVal] = rgbToCmyk(r, g, b);
    const [okL, okC, okH] = rgbToOklch(r, g, b);

    previewBox.style.backgroundColor = hex;
    previewBox.textContent = hex;
    // text color based on luminance
    const lum = relativeLuminance(r, g, b);
    previewBox.style.color = lum > 0.179 ? '#000000' : '#ffffff';

    nativeColorInput.value = hex;

    rSlider.value = String(r);
    gSlider.value = String(g);
    bSlider.value = String(b);

    rVal.textContent = String(r);
    gVal.textContent = String(g);
    bVal.textContent = String(b);

    formatInputs.HEX.value = hex;
    formatInputs.RGB.value = `rgb(${r}, ${g}, ${b})`;
    formatInputs.HSL.value = `hsl(${hVal}, ${sVal}%, ${lVal}%)`;
    formatInputs.HSV.value = `hsv(${hsvH}, ${hsvS}%, ${hsvV}%)`;
    formatInputs.CMYK.value = `cmyk(${cVal}%, ${mVal}%, ${yVal}%, ${kVal}%)`;
    formatInputs.OKLCH.value = `oklch(${okL} ${okC} ${okH})`;
  }

  function updateFromColorString(/** @type {string} */ str) {
    const parsed = parseColor(str);
    if (parsed) {
      currentRgb = [parsed[0], parsed[1], parsed[2]];
      updateBlindnessTab();
    }
    // Text that is not a color goes back to the current values.
    updateColorUI();
  }

  nativeColorInput.addEventListener('input', () => {
    updateFromColorString(nativeColorInput.value);
  });

  const onSliderChange = () => {
    currentRgb = [Number(rSlider.value), Number(gSlider.value), Number(bSlider.value)];
    updateColorUI();
    updateBlindnessTab();
  };
  rSlider.addEventListener('input', onSliderChange);
  gSlider.addEventListener('input', onSliderChange);
  bSlider.addEventListener('input', onSliderChange);

  useAccentBtn.addEventListener('click', async () => {
    const hex = rgbToHex(currentRgb[0], currentRgb[1], currentRgb[2]);
    await ctx.system?.settings.set('accent', hex);
    ctx.notify({ title: t('converter.accentSet'), level: 'success' });
  });

  // ─── TAB 2: Palette Generator ──────────────────────────────────────
  const palPane = tabPanes.palette;
  const palCard = h('div', { class: 'nx-colorlab-card' });
  const palBar = h('div', { style: 'display: flex; gap: 10px; align-items: center; flex-wrap: wrap;' });

  const harmonySelect = h(
    'select',
    { class: 'nx-select' },
    h('option', { value: 'complementary' }, t('palette.complementary')),
    h('option', { value: 'analogous' }, t('palette.analogous')),
    h('option', { value: 'triadic' }, t('palette.triadic')),
    h('option', { value: 'tetradic' }, t('palette.tetradic')),
    h('option', { value: 'monochromatic' }, t('palette.monochromatic')),
    h('option', { value: 'shades' }, t('palette.shades')),
  );

  const generateBtn = h('button', { class: 'nx-btn is-primary' }, icon('refresh', { size: 14 }), t('palette.generate'));
  const exportCssBtn = h('button', { class: 'nx-btn is-sm is-ghost' }, t('palette.exportCss'));
  const exportJsonBtn = h('button', { class: 'nx-btn is-sm is-ghost' }, t('palette.exportJson'));
  const exportScssBtn = h('button', { class: 'nx-btn is-sm is-ghost' }, t('palette.exportScss'));
  const saveVfsBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost' },
    icon('download', { size: 14 }),
    t('palette.saveVfs'),
  );
  const openVfsBtn = h(
    'button',
    { class: 'nx-btn is-sm is-ghost' },
    icon('folder', { size: 14 }),
    t('palette.openVfs'),
  );
  const createThemeBtn = h(
    'button',
    { class: 'nx-btn is-sm is-primary' },
    icon('palette', { size: 14 }),
    t('palette.createTheme'),
  );

  palBar.append(
    h('label', { style: 'font-size: 12px; font-weight: 600;' }, t('palette.harmony')),
    harmonySelect,
    generateBtn,
    exportCssBtn,
    exportJsonBtn,
    exportScssBtn,
    saveVfsBtn,
    openVfsBtn,
    createThemeBtn,
  );

  const paletteRow = h('div', { class: 'nx-colorlab-palette-row' });
  palCard.append(palBar, paletteRow);
  palPane.append(palCard);

  /** @type {{ hex: string, locked: boolean }[]} */
  let currentPalette = args.restoredState?.palette ?? [
    { hex: '#4285f4', locked: false },
    { hex: '#ea4335', locked: false },
    { hex: '#fbbc05', locked: false },
    { hex: '#34a853', locked: false },
    { hex: '#8ab4f8', locked: false },
  ];

  function renderPalette() {
    ctx.window?.stateChanged();
    paletteRow.replaceChildren();
    for (let i = 0; i < currentPalette.length; i++) {
      const item = currentPalette[i];
      const cell = h('div', { class: 'nx-colorlab-palette-cell', style: `background-color: ${item.hex};` });
      const parsed = parseColor(item.hex) || [0, 0, 0, 1];
      const lum = relativeLuminance(parsed[0], parsed[1], parsed[2]);
      cell.style.color = lum > 0.179 ? '#000000' : '#ffffff';

      const label = h('span', {}, item.hex.toUpperCase());
      const lockBtn = h(
        'button',
        { class: 'nx-colorlab-palette-lock', title: item.locked ? t('palette.unlock') : t('palette.lock') },
        icon(item.locked ? 'lock' : 'unlock', { size: 12 }),
      );
      lockBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        item.locked = !item.locked;
        renderPalette();
      });

      cell.addEventListener('click', () => {
        updateFromColorString(item.hex);
        switchTab('converter');
      });

      cell.append(lockBtn, label);
      paletteRow.append(cell);
    }
  }

  generateBtn.addEventListener('click', () => {
    // @ts-ignore
    const harm = harmonySelect.value;
    const baseCol = currentPalette.find((p) => p.locked)?.hex || rgbToHex(currentRgb[0], currentRgb[1], currentRgb[2]);
    const pRgb = parseColor(baseCol) || [66, 133, 244];
    const newHexes = generatePalette([pRgb[0], pRgb[1], pRgb[2]], harm);

    for (let i = 0; i < currentPalette.length; i++) {
      if (!currentPalette[i].locked && newHexes[i]) {
        currentPalette[i].hex = newHexes[i];
      }
    }
    renderPalette();
  });

  exportCssBtn.addEventListener('click', async () => {
    const css = `:root {\n${currentPalette.map((p, i) => `  --color-${i + 1}: ${p.hex};`).join('\n')}\n}`;
    await copy(css);
  });

  exportJsonBtn.addEventListener('click', async () => {
    const json = JSON.stringify({ palette: currentPalette.map((p) => p.hex) }, null, 2);
    await copy(json);
  });

  exportScssBtn.addEventListener('click', async () => {
    const scss = currentPalette.map((p, i) => `$color-${i + 1}: ${p.hex};`).join('\n');
    await copy(scss);
  });

  createThemeBtn.addEventListener('click', () => {
    void ctx.commands?.execute?.('settings.open', {
      page: 'themeEditor',
      seed: currentPalette[0]?.hex,
      secondary: currentPalette[1]?.hex,
    });
  });

  saveVfsBtn.addEventListener('click', async () => {
    const json = JSON.stringify(
      { palette: currentPalette.map((p) => p.hex), created: new Date().toISOString() },
      null,
      2,
    );
    const filename = `palette-${Date.now()}.json`;
    try {
      await ctx.fs.writeFile(`${ctx.fs.home}/Documents/Palettes/${filename}`, json, { createParents: true });
      ctx.notify({ title: t('palette.saved'), level: 'success' });
    } catch (error) {
      ctx.log.warn('Could not save the palette', error);
      void ctx.dialog.alert(t('dialog.saveFailed', { name: filename }));
    }
  });

  openVfsBtn.addEventListener('click', async () => {
    const path = await ctx.dialog.openFile({ accept: ['.json'], startIn: `${ctx.fs.home}/Documents/Palettes` });
    if (typeof path !== 'string') return;
    try {
      const { palette } = JSON.parse(checkDocument(await ctx.fs.readText(path), 'palette'));
      const colors = palette.map((/** @type {string} */ text) => {
        const rgb = parseColor(text);
        if (!rgb) throw new Error(`Not a color: ${text}`);
        return { hex: rgbToHex(rgb[0], rgb[1], rgb[2]), locked: false };
      });
      if (colors.length === 0) throw new Error('No colors');
      currentPalette = colors;
      renderPalette();
    } catch (error) {
      ctx.log.warn('Could not open the palette', error);
      void ctx.dialog.alert(t('dialog.openFailed', { name: path.split('/').pop() }));
    }
  });

  renderPalette();

  // ─── TAB 3: Contrast Checker ───────────────────────────────────────
  const contrastPane = tabPanes.contrast;
  const contrastCard = h('div', { class: 'nx-colorlab-card' });

  let [txtHex, bgHex] = args.restoredState?.contrast ?? ['#ffffff', '#1e293b'];

  const contrastPickers = h(
    'div',
    { style: 'display: flex; gap: 16px; flex-wrap: wrap; align-items: center;' },
    h(
      'div',
      { style: 'display: flex; gap: 8px; align-items: center;' },
      h('label', { style: 'font-weight: 600;' }, t('contrast.textColor')),
      h('input', { 'aria-label': t('contrast.textColor'), type: 'color', value: txtHex, id: 'nx-contrast-txt' }),
    ),
    h(
      'div',
      { style: 'display: flex; gap: 8px; align-items: center;' },
      h('label', { style: 'font-weight: 600;' }, t('contrast.bgColor')),
      h('input', { 'aria-label': t('contrast.bgColor'), type: 'color', value: bgHex, id: 'nx-contrast-bg' }),
    ),
  );

  const ratioDisplay = h('div', { class: 'nx-colorlab-contrast-score' }, '10.5 : 1');
  const badgeContainer = h('div', { class: 'nx-colorlab-badges' });

  const samplePreview = h(
    'div',
    {
      style: `padding: 24px; border-radius: var(--radius-md); background: ${bgHex}; color: ${txtHex}; display: flex; flex-direction: column; gap: 12px; border: 1px solid var(--border);`,
    },
    h('h3', { style: 'margin: 0; font-size: 20px; font-weight: bold;' }, t('contrast.sampleLarge')),
    h('p', { style: 'margin: 0; font-size: 14px; line-height: 1.5;' }, t('contrast.sampleNormal')),
  );

  contrastCard.append(contrastPickers, ratioDisplay, badgeContainer, samplePreview);
  contrastPane.append(contrastCard);

  function updateContrast() {
    ctx.window?.stateChanged();
    const pTxt = parseColor(txtHex) || [255, 255, 255, 1];
    const pBg = parseColor(bgHex) || [0, 0, 0, 1];
    const ratio = contrastRatio([pTxt[0], pTxt[1], pTxt[2]], [pBg[0], pBg[1], pBg[2]]);
    const apca = apcaContrast([pTxt[0], pTxt[1], pTxt[2]], [pBg[0], pBg[1], pBg[2]]);

    // Rounded down, so that 4.496 does not look like the 4.5 that it fails.
    ratioDisplay.textContent = `${(Math.floor(Number((ratio * 100).toFixed(6))) / 100).toFixed(2)} : 1`;

    samplePreview.style.backgroundColor = bgHex;
    samplePreview.style.color = txtHex;

    badgeContainer.replaceChildren();

    const normalAA = ratio >= 4.5;
    const normalAAA = ratio >= 7.0;
    const largeAA = ratio >= 3.0;
    const largeAAA = ratio >= 4.5;

    const makeBadge = (/** @type {string} */ label, /** @type {boolean} */ pass) =>
      h(
        'span',
        { class: `nx-colorlab-badge ${pass ? 'pass' : 'fail'}` },
        `${label}: ${pass ? t('contrast.pass') : t('contrast.fail')}`,
      );

    badgeContainer.append(
      makeBadge(t('contrast.aaNormal'), normalAA),
      makeBadge(t('contrast.aaaNormal'), normalAAA),
      makeBadge(t('contrast.aaLarge'), largeAA),
      makeBadge(t('contrast.aaaLarge'), largeAAA),
      h('span', { class: 'nx-colorlab-badge pass' }, `${t('contrast.apcaScore')}: ${apca}`),
    );
  }

  contrastPickers.querySelector('#nx-contrast-txt')?.addEventListener('input', (e) => {
    // @ts-ignore
    txtHex = e.target.value;
    updateContrast();
  });
  contrastPickers.querySelector('#nx-contrast-bg')?.addEventListener('input', (e) => {
    // @ts-ignore
    bgHex = e.target.value;
    updateContrast();
  });
  updateContrast();

  // ─── TAB 4: Color Blindness ────────────────────────────────────────
  const blindPane = tabPanes.blindness;
  const blindCard = h('div', { class: 'nx-colorlab-card' });
  const blindList = h('div', { style: 'display: flex; flex-direction: column; gap: 12px;' });
  blindCard.append(blindList);
  blindPane.append(blindCard);

  const blindnessTypes = [
    { key: 'normal', name: t('blindness.normal'), fn: (/** @type {[number, number, number]} */ c) => c },
    {
      key: 'protanopia',
      name: t('blindness.protanopia'),
      fn: (/** @type {[number, number, number]} */ c) => simulateColorBlindness(c, 'protanopia'),
    },
    {
      key: 'deuteranopia',
      name: t('blindness.deuteranopia'),
      fn: (/** @type {[number, number, number]} */ c) => simulateColorBlindness(c, 'deuteranopia'),
    },
    {
      key: 'tritanopia',
      name: t('blindness.tritanopia'),
      fn: (/** @type {[number, number, number]} */ c) => simulateColorBlindness(c, 'tritanopia'),
    },
    {
      key: 'achromatopsia',
      name: t('blindness.achromatopsia'),
      fn: (/** @type {[number, number, number]} */ c) => simulateColorBlindness(c, 'achromatopsia'),
    },
  ];

  function updateBlindnessTab() {
    blindList.replaceChildren();
    for (const b of blindnessTypes) {
      const simulated = b.fn(currentRgb);
      const simHex = rgbToHex(simulated[0], simulated[1], simulated[2]);

      const row = h(
        'div',
        {
          style:
            'display: flex; align-items: center; gap: 16px; background: var(--surface-1); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border);',
        },
        h('div', {
          style: `width: 50px; height: 36px; border-radius: 4px; background: ${simHex}; border: 1px solid var(--border);`,
        }),
        h(
          'div',
          { style: 'flex: 1;' },
          h('div', { style: 'font-weight: 600; font-size: 13px;' }, b.name),
          h(
            'div',
            { style: 'font-size: 11px; font-family: var(--font-mono); color: var(--text-2);' },
            simHex.toUpperCase(),
          ),
        ),
      );
      blindList.append(row);
    }
  }
  updateBlindnessTab();

  // ─── TAB 5: Gradient Builder ───────────────────────────────────────
  const gradPane = tabPanes.gradient;
  const gradCard = h('div', { class: 'nx-colorlab-card' });

  let [gradType, gradAngle, stop1, stop2] = args.restoredState?.gradient ?? ['linear', 90, '#4285f4', '#ea4335'];

  const gradControls = h('div', { style: 'display: flex; gap: 12px; align-items: center; flex-wrap: wrap;' });
  const gradTypeSelect = h(
    'select',
    { class: 'nx-select' },
    h('option', { value: 'linear' }, t('gradient.linear')),
    h('option', { value: 'radial' }, t('gradient.radial')),
    h('option', { value: 'conic' }, t('gradient.conic')),
  );
  gradTypeSelect.value = gradType;
  const angleSlider = h('input', {
    'aria-label': t('gradient.angle').replace(/:$/, ''),
    type: 'range',
    min: '0',
    max: '360',
    value: String(gradAngle),
  });
  const angleLabel = h(
    'span',
    { style: 'font-family: var(--font-mono); font-size: 12px; min-width: 36px;' },
    `${gradAngle}°`,
  );

  const stop1Picker = h('input', { type: 'color', value: stop1 });
  const stop2Picker = h('input', { type: 'color', value: stop2 });

  gradControls.append(
    h('label', { style: 'font-size: 12px; font-weight: 600;' }, t('gradient.type')),
    gradTypeSelect,
    h('label', { style: 'font-size: 12px; font-weight: 600;' }, t('gradient.angle')),
    angleSlider,
    angleLabel,
    stop1Picker,
    stop2Picker,
  );

  const gradBox = h('div', { class: 'nx-colorlab-gradient-preview' });
  const cssCode = h('input', { class: 'nx-colorlab-format', readonly: 'true', style: 'width: 100%;' });
  const copyCssBtn = h(
    'button',
    { class: 'nx-btn is-sm is-primary' },
    icon('copy', { size: 14 }),
    t('gradient.copyCss'),
  );

  gradCard.append(gradControls, gradBox, h('div', { style: 'display: flex; gap: 8px;' }, cssCode, copyCssBtn));
  gradPane.append(gradCard);

  function updateGradient() {
    ctx.window?.stateChanged();
    angleSlider.disabled = gradType === 'radial'; // a circle has no angle
    let cssVal = '';
    if (gradType === 'linear') {
      cssVal = `linear-gradient(${gradAngle}deg, ${stop1}, ${stop2})`;
    } else if (gradType === 'radial') {
      cssVal = `radial-gradient(circle, ${stop1}, ${stop2})`;
    } else if (gradType === 'conic') {
      cssVal = `conic-gradient(from ${gradAngle}deg, ${stop1}, ${stop2})`;
    }
    gradBox.style.background = cssVal;
    cssCode.value = `background: ${cssVal};`;
  }

  gradTypeSelect.addEventListener('change', () => {
    // @ts-ignore
    gradType = gradTypeSelect.value;
    updateGradient();
  });
  angleSlider.addEventListener('input', () => {
    gradAngle = Number(angleSlider.value);
    angleLabel.textContent = `${gradAngle}°`;
    updateGradient();
  });
  stop1Picker.addEventListener('input', () => {
    stop1 = stop1Picker.value;
    updateGradient();
  });
  stop2Picker.addEventListener('input', () => {
    stop2 = stop2Picker.value;
    updateGradient();
  });
  copyCssBtn.addEventListener('click', async () => {
    await copy(cssCode.value);
  });
  updateGradient();

  // ─── TAB 6: Extract from Image ─────────────────────────────────────
  const imgPane = tabPanes.image;
  const imgCard = h('div', { class: 'nx-colorlab-card' });

  const openImgBtn = h('button', { class: 'nx-btn is-primary' }, icon('folder', { size: 14 }), t('image.openButton'));
  const imgPreviewCanvas = h('canvas', {
    width: 320,
    height: 200,
    style:
      'max-width: 100%; align-self: flex-start; border-radius: 4px; border: 1px solid var(--border); display: none;',
  });
  const extractedSwatches = h('div', { class: 'nx-colorlab-palette-row', style: 'margin-top: 12px; display: none;' });

  imgCard.append(
    h('div', { style: 'display: flex; gap: 12px; align-items: center;' }, openImgBtn),
    imgPreviewCanvas,
    extractedSwatches,
  );
  imgPane.append(imgCard);

  openImgBtn.addEventListener('click', async () => {
    const path = await ctx.dialog.openFile({ accept: ['image/*'] });
    try {
      if (typeof path === 'string') {
        const blob = await ctx.fs.readFile(path, { as: 'blob' });
        if (blob) {
          const img = new Image();
          img.src = URL.createObjectURL(blob);
          await img.decode().finally(() => URL.revokeObjectURL(img.src));

          imgPreviewCanvas.style.display = 'block';
          const cCtx = imgPreviewCanvas.getContext('2d');
          if (cCtx) {
            const scale = Math.min(320 / img.width, 200 / img.height);
            imgPreviewCanvas.width = Math.max(1, Math.round(img.width * scale));
            imgPreviewCanvas.height = Math.max(1, Math.round(img.height * scale));
            cCtx.clearRect(0, 0, imgPreviewCanvas.width, imgPreviewCanvas.height);
            cCtx.drawImage(img, 0, 0, imgPreviewCanvas.width, imgPreviewCanvas.height);
            const imgData = cCtx.getImageData(0, 0, imgPreviewCanvas.width, imgPreviewCanvas.height);
            const colors = [...new Set(extractKMeansColors(imgData.data, 5))];

            extractedSwatches.style.display = 'flex';
            extractedSwatches.replaceChildren();
            for (const hex of colors) {
              const cell = h('div', { class: 'nx-colorlab-palette-cell', style: `background-color: ${hex};` });
              const [r, g, b] = parseColor(hex) ?? [0, 0, 0];
              cell.style.color = relativeLuminance(r, g, b) > 0.179 ? '#000000' : '#ffffff';
              cell.append(h('span', {}, hex.toUpperCase()));
              cell.addEventListener('click', () => {
                updateFromColorString(hex);
                switchTab('converter');
              });
              extractedSwatches.append(cell);
            }
            ctx.notify({ title: t('image.extracted', { count: colors.length }), level: 'success' });
          }
        }
      }
    } catch (error) {
      ctx.log.warn('Could not open the file', error);
      void ctx.dialog.alert(t('dialog.openFailed', { name: String(path).split('/').pop() }));
    }
  });

  // Initial render
  updateColorUI();

  return {
    saveState: () => ({
      rgb: currentRgb,
      palette: currentPalette,
      contrast: [txtHex, bgHex],
      gradient: [gradType, gradAngle, stop1, stop2],
    }),
    unmount: () => root.remove(),
  };
}

export const commands = {
  'colorlab.open': (ctx, args) => {
    return ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.colorlab', args });
  },
};

export const terminal = {
  color: async (ctx, io) => {
    const args = io.args || [];
    if (args.length === 0) {
      await ctx.commands?.execute?.('shell.launchApp', { appId: 'nexus.colorlab' });
      return 0;
    }
    const raw = args.join(' ');
    const parsed = parseColor(raw);
    if (!parsed) {
      io.err(`${ctx.i18n.t('terminal.badColor', { text: raw })}\n`);
      return 1;
    }
    const [r, g, b] = parsed;
    const hex = rgbToHex(r, g, b);
    const [h, s, l] = rgbToHsl(r, g, b);
    const [c, m, y, k] = rgbToCmyk(r, g, b);
    const [okL, okC, okH] = rgbToOklch(r, g, b);

    io.out(`HEX:   ${hex}\n`);
    io.out(`RGB:   rgb(${r}, ${g}, ${b})\n`);
    io.out(`HSL:   hsl(${h}, ${s}%, ${l}%)\n`);
    io.out(`CMYK:  cmyk(${c}%, ${m}%, ${y}%, ${k}%)\n`);
    io.out(`OKLCH: oklch(${okL} ${okC} ${okH})\n`);
    return 0;
  },
};
