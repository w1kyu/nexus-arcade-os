// @ts-check
import { h, icon } from '../../ui/dom.js';
import { embedImages, renderMarkdown } from '../../ui/markdown.js';
import { openModal } from '../../ui/overlay.js';
import { parentOf, resolvePath } from '../../ui/paths.js';
import { checkDocument, followFile } from '../../ui/document.js';
import {
  createPresentDoc,
  generateStandaloneHtml,
  parsePresentDoc,
  parseSlides,
  PRESENT_TEMPLATES,
  PRESENT_THEMES,
  serializePresentDoc,
} from './model.js';
import './styles.css';

/**
 * Commands exported by nexus.present.
 * @type {import('../../kernel/types').AppModule['commands']}
 */
export const commands = {
  'present.new': (ctx) => ctx.commands.execute('shell.launchApp', { appId: 'nexus.present', args: { newFile: true } }),
};

/** @type {import('../../kernel/types').AppModule['terminal']} */
export const terminal = {
  present: async (ctx, io) => {
    const args = io.args[0] ? { path: resolvePath(io.args[0], io.cwd, ctx.fs.home) } : {};
    await ctx.commands.execute('shell.launchApp', { appId: 'nexus.present', args });
    return 0;
  },
};

/**
 * Main application mount for Nexus Present.
 * @type {import('../../kernel/types').AppModule['mount']}
 */
export async function mount(container, ctx, args) {
  const t = (/** @type {string} */ key, /** @type {Record<string, unknown>=} */ vars) => ctx.i18n.t(key, vars);
  const fs = /** @type {any} */ (ctx.fs);

  const restored = args.restoredState;
  let currentPath = /** @type {string | null} */ (
    restored ? (restored.path ?? null) : (args.intent?.path ?? args.path ?? null)
  );
  let isDirty = false;

  /** @type {import('./model.js').PresentDoc} */
  let doc = restored?.dirty
    ? parsePresentDoc(restored.doc)
    : createPresentDoc(t('app.untitled', 'Untitled Presentation'));
  let currentSlideIndex = 0;
  let parsedSlides = parseSlides(doc.source);
  /** @type {string[]} */
  let renderedSlidesHtml = [];

  // Presenter mode state
  let isPresenterOpen = false;
  let timerSeconds = 0;
  let timerRunning = false;
  /** @type {number | null} */
  let timerInterval = null;

  // ─── Status indicator ────────────────────────────────────────────────────
  const statusLabel = h('span', { class: 'nx-present-status' }, '');
  function updateStatus(dirty = false) {
    isDirty = dirty;
    statusLabel.textContent = isDirty ? '●' : '';
    statusLabel.title = isDirty ? t('common.unsaved') : t('common.saved');
    // The session keeps the unsaved work for the next start, and forgets it after a save.
    ctx.window?.stateChanged();
  }

  const file = followFile(ctx, {
    restored,
    path: () => currentPath,
    isDirty: () => isDirty,
    askReplace: (name) => t('dialog.confirmChanged', { name }),
    moved: (path) => {
      currentPath = path;
      ctx.window?.stateChanged();
    },
    removed: () => updateStatus(true),
    reload: (path) => loadFile(path),
  });

  /** Asks before unsaved changes are lost. */
  const mayDiscard = async () => !isDirty || ctx.dialog.confirm(t('dialog.confirmUnsaved'));

  // ─── Slide Rendering ─────────────────────────────────────────────────────
  const images = new Map();
  let started = 0;
  let shown = 0;
  async function refreshRenderedSlides() {
    const run = ++started;
    parsedSlides = parseSlides(doc.source);
    if (currentSlideIndex >= parsedSlides.length) {
      currentSlideIndex = Math.max(0, parsedSlides.length - 1);
    }

    // Render markdown for all slides
    const dir = currentPath ? parentOf(currentPath) : fs.home;
    const renders = await Promise.all(
      parsedSlides.map(async (slide) =>
        embedImages(await renderMarkdown(slide.content, { math: true, footnotes: true }), fs, dir, images),
      ),
    );
    if (run < shown) return; // a later text was faster than the pictures of this one
    shown = run;
    renderedSlidesHtml = renders;
    renderCurrentSlide();
    updateSlideCounter();
    if (isPresenterOpen) {
      renderPresenterContent();
    }
  }

  const slideFrame = h('div', { class: 'nx-present-slide-frame' });
  const slideBody = h('div', { class: 'nx-present-slide-body' });
  const slideFooter = h('div', { class: 'nx-present-slide-footer' });
  const slideFooterTitle = h('span', {}, doc.title);
  const slideFooterCounter = h('span', {}, '');
  slideFooter.append(slideFooterTitle, slideFooterCounter);
  slideFrame.append(slideBody, slideFooter);

  function applySlideTheme(frameEl) {
    const theme = PRESENT_THEMES[doc.theme] || PRESENT_THEMES.dark;
    frameEl.style.backgroundColor = theme.bg;
    frameEl.style.color = theme.text;
    frameEl.style.fontFamily = theme.font;
    frameEl.style.setProperty('--color-accent', theme.accent);
    frameEl.classList.toggle('ratio-4-3', doc.aspectRatio === '4:3');
  }

  /** Makes the slide smaller as a whole: a narrow frame would break the lines in other places than the show. */
  function fitSlide() {
    const [width, height] = doc.aspectRatio === '4:3' ? [720, 540] : [800, 450];
    const fit = Math.min((stage.clientWidth - 48) / width, (stage.clientHeight - 48) / height, 1);
    if (fit > 0) slideFrame.style.zoom = String(fit);
  }

  function renderCurrentSlide() {
    applySlideTheme(slideFrame);
    fitSlide();
    slideFooterTitle.textContent = doc.title;
    slideFooterCounter.textContent = `${currentSlideIndex + 1} / ${parsedSlides.length}`;

    const currentHtml = renderedSlidesHtml[currentSlideIndex] ?? '';
    slideBody.innerHTML = currentHtml;
  }

  /** A finished slide, for the paper and the presenter view. @param {number} i */
  function slideElement(i) {
    const body = h('div', { class: 'nx-present-slide-body' });
    body.innerHTML = renderedSlidesHtml[i] ?? '';
    const counter = h('span', {}, `${i + 1} / ${renderedSlidesHtml.length}`);
    const footer = h('div', { class: 'nx-present-slide-footer' }, h('span', {}, doc.title), counter);
    const frame = h('div', { class: 'nx-present-slide-frame' }, body, footer);
    applySlideTheme(frame);
    return frame;
  }

  function updateSlideCounter() {
    editorHeader.lastChild.textContent = t('editor.count', { count: parsedSlides.length });
    slideCounterText.textContent = t('nav.slideOf', {
      current: currentSlideIndex + 1,
      total: parsedSlides.length,
    });
    slideFooterCounter.textContent = `${currentSlideIndex + 1} / ${parsedSlides.length}`;
  }

  function goToSlide(idx) {
    if (idx < 0 || idx >= parsedSlides.length) return;
    currentSlideIndex = idx;
    renderCurrentSlide();
    updateSlideCounter();
    if (isPresenterOpen) renderPresenterContent();
  }

  function nextSlide() {
    if (currentSlideIndex < parsedSlides.length - 1) {
      goToSlide(currentSlideIndex + 1);
    }
  }

  function prevSlide() {
    if (currentSlideIndex > 0) {
      goToSlide(currentSlideIndex - 1);
    }
  }

  // ─── Left Panel: Markdown Editor ─────────────────────────────────────────
  const editorPanel = h('div', { class: 'nx-present-editor-panel nx-side-panel' });
  const editorHeader = h('div', { class: 'nx-present-editor-header' }, [
    h('span', {}, t('editor.hint')),
    h('span', {}, t('editor.count', { count: parsedSlides.length })),
  ]);

  const textarea = /** @type {HTMLTextAreaElement} */ (
    h(
      'textarea',
      { 'aria-label': ctx.i18n.t('editor.source'), class: 'nx-present-source', spellcheck: 'false' },
      doc.source,
    )
  );

  let debounceTimer = null;
  textarea.addEventListener('input', () => {
    doc.source = textarea.value;
    updateStatus(true);
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(refreshRenderedSlides, 250);
  });

  editorPanel.append(editorHeader, textarea);

  // ─── Right Panel: Preview & Navigation ───────────────────────────────────
  const previewPanel = h('div', { class: 'nx-present-preview-panel' });
  const stage = h('div', { class: 'nx-present-stage' }, [slideFrame]);

  const navBar = h('div', { class: 'nx-present-nav-bar' });
  const prevBtn = h('button', { class: 'nx-btn is-xs', title: t('nav.prev', 'Previous slide') }, [
    icon('chevron-left'),
    h('span', {}, t('nav.prevShort')),
  ]);
  prevBtn.addEventListener('click', prevSlide);

  const nextBtn = h('button', { class: 'nx-btn is-xs', title: t('nav.next', 'Next slide') }, [
    h('span', {}, t('nav.nextShort')),
    icon('chevron-right'),
  ]);
  nextBtn.addEventListener('click', nextSlide);

  const slideCounterText = h('span', { class: 'nx-present-slide-counter' }, '');
  updateSlideCounter();

  navBar.append(prevBtn, slideCounterText, nextBtn);

  previewPanel.append(stage, navBar);

  // ─── Fullscreen Slide Show Mode ──────────────────────────────────────────
  function launchFullscreenSlideShow() {
    const overlay = h('div', { class: 'nx-present-fullscreen-overlay', tabindex: '-1' });
    const focusBefore = /** @type {HTMLElement | null} */ (document.activeElement);
    const fullFrame = h('div', { class: 'nx-present-slide-frame' });
    const fullBody = h('div', { class: 'nx-present-slide-body' });
    const fullFooter = h('div', { class: 'nx-present-slide-footer' });
    const fullTitle = h('span', {}, doc.title);
    const fullCounter = h('span', {}, '');
    fullFooter.append(fullTitle, fullCounter);
    fullFrame.append(fullBody, fullFooter);

    const exitBtn = h('button', { class: 'nx-present-exit' }, t('nav.exit'));
    exitBtn.addEventListener('click', closeFullscreen);

    overlay.append(fullFrame, exitBtn);
    document.body.appendChild(overlay);
    // With the focus outside of the window its own arrow keys do not move the slides a second time.
    overlay.focus();

    function updateFullscreenSlide() {
      applySlideTheme(fullFrame);
      fullBody.innerHTML = renderedSlidesHtml[currentSlideIndex] ?? '';
      fullCounter.textContent = `${currentSlideIndex + 1} / ${parsedSlides.length}`;

      // Scale to fit window
      const is43 = doc.aspectRatio === '4:3';
      const baseW = is43 ? 720 : 800;
      const baseH = is43 ? 540 : 450;
      const scaleX = (window.innerWidth * 0.95) / baseW;
      const scaleY = (window.innerHeight * 0.95) / baseH;
      const scale = Math.min(scaleX, scaleY);
      fullFrame.style.transform = `scale(${scale})`;
    }

    function handleFullscreenKeys(e) {
      if (e.key === 'Escape') {
        closeFullscreen();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        if (currentSlideIndex < parsedSlides.length - 1) {
          goToSlide(currentSlideIndex + 1);
          updateFullscreenSlide();
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Backspace') {
        e.preventDefault();
        if (currentSlideIndex > 0) {
          goToSlide(currentSlideIndex - 1);
          updateFullscreenSlide();
        }
      }
    }

    function closeFullscreen() {
      window.removeEventListener('keydown', handleFullscreenKeys);
      window.removeEventListener('resize', updateFullscreenSlide);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      overlay.remove();
      focusBefore?.focus();
    }

    window.addEventListener('keydown', handleFullscreenKeys, { signal: ctx.signal });
    window.addEventListener('resize', updateFullscreenSlide, { signal: ctx.signal });
    ctx.signal.addEventListener('abort', closeFullscreen, { once: true });
    // In fullscreen the browser takes the Esc key: the slideshow ends with it.
    overlay.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) closeFullscreen();
    });
    updateFullscreenSlide();

    if (overlay.requestFullscreen) {
      overlay.requestFullscreen().catch(() => {});
    }
  }

  // ─── Presenter Mode View ─────────────────────────────────────────────────
  const currentPreviewEl = h('div', { class: 'nx-presenter-current-preview' });
  const nextPreviewEl = h('div', { class: 'nx-presenter-next-preview' });
  const notesBodyEl = h('div', { class: 'nx-presenter-notes-body' });
  const timerDisplayEl = h('span', {}, '00:00');

  function renderPresenterContent() {
    currentPreviewEl.replaceChildren(slideElement(currentSlideIndex));
    nextPreviewEl.replaceChildren(
      currentSlideIndex + 1 < renderedSlidesHtml.length
        ? slideElement(currentSlideIndex + 1)
        : h('div', { style: 'color: var(--text-3); font-size: 12px;' }, t('presenter.end')),
    );

    // Notes
    const curSlide = parsedSlides[currentSlideIndex];
    notesBodyEl.textContent = curSlide?.notes || t('presenter.noNotes', 'No notes for this slide.');
  }

  function startTimer() {
    timerRunning = true;
    timerInterval = /** @type {any} */ (
      // eslint-disable-next-line no-restricted-syntax -- stopTimer() clears it; the app cleanup calls stopTimer()
      setInterval(() => {
        timerSeconds += 1;
        const mins = String(Math.floor(timerSeconds / 60)).padStart(2, '0');
        const secs = String(timerSeconds % 60).padStart(2, '0');
        timerDisplayEl.textContent = `${mins}:${secs}`;
      }, 1000)
    );
  }

  function stopTimer() {
    timerRunning = false;
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function resetTimer() {
    stopTimer();
    timerSeconds = 0;
    timerDisplayEl.textContent = '00:00';
    startTimer();
  }

  async function openPresenterMode() {
    isPresenterOpen = true;
    if (!timerRunning) startTimer();

    const presenterRoot = h('div', { class: 'nx-presenter-modal' });
    const nextButton = h('button', { class: 'nx-btn is-xs is-primary', onclick: nextSlide }, t('presenter.nextSlide'));

    // Header with timer and controls
    const timerHeader = h('div', { class: 'nx-presenter-header' }, [
      h('div', { class: 'nx-present-group' }, [
        icon('clock'),
        h('span', { class: 'nx-presenter-timer' }, [timerDisplayEl]),
        h('button', { class: 'nx-btn is-xs', onclick: resetTimer }, t('presenter.resetTimer', 'Reset timer')),
      ]),
      h('div', { class: 'nx-present-group' }, [
        h('button', { class: 'nx-btn is-xs', onclick: prevSlide }, t('presenter.previous')),
        nextButton,
      ]),
    ]);

    // Slides & Notes body
    const bodyEl = h('div', { class: 'nx-presenter-body' }, [
      h('div', { class: 'nx-presenter-slides-col' }, [
        h('div', { class: 'nx-presenter-card' }, [
          h('span', { class: 'nx-presenter-card-title' }, t('presenter.currentSlide', 'Current Slide')),
          currentPreviewEl,
        ]),
        h('div', { class: 'nx-presenter-card' }, [
          h('span', { class: 'nx-presenter-card-title' }, t('presenter.nextSlide', 'Next Slide')),
          nextPreviewEl,
        ]),
      ]),
      h('div', { class: 'nx-presenter-notes-col' }, [
        h(
          'span',
          { class: 'nx-presenter-card-title', style: 'margin-bottom: 8px;' },
          t('presenter.notes', 'Speaker Notes'),
        ),
        notesBodyEl,
      ]),
    ]);

    presenterRoot.append(timerHeader, bodyEl);
    renderPresenterContent();

    const closed = openModal({
      title: `${t('presenter.title', 'Presenter View')} — ${doc.title}`,
      body: presenterRoot,
      actions: [{ label: t('common.close'), value: undefined, variant: 'ghost' }],
      size: 'lg',
    });
    nextButton.focus(); // not "Reset timer": Space goes to the next slide
    await closed;
    isPresenterOpen = false;
    stopTimer();
  }

  // ─── Toolbar ─────────────────────────────────────────────────────────────
  const toolbar = h('div', { class: 'nx-present-toolbar' });

  // File buttons
  const newBtn = h('button', { class: 'nx-btn is-xs' }, [icon('plus'), h('span', {}, t('toolbar.new', 'New'))]);
  newBtn.addEventListener('click', async () => {
    if (!(await mayDiscard())) return;
    doc = createPresentDoc(t('app.untitled', 'Untitled Presentation'));
    currentPath = null;
    currentSlideIndex = 0;
    textarea.value = doc.source;
    themeSelect.value = doc.theme;
    ratioSelect.value = doc.aspectRatio;
    updateStatus(false);
    await refreshRenderedSlides();
  });

  const openBtn = h('button', { class: 'nx-btn is-xs' }, [icon('folder'), h('span', {}, t('toolbar.open', 'Open'))]);
  openBtn.addEventListener('click', async () => {
    if (!(await mayDiscard())) return;
    const path = await ctx.dialog.openFile({ accept: ['.npresent', '.md', '.markdown'] });
    if (typeof path === 'string') loadFile(path);
  });

  const saveBtn = h('button', { class: 'nx-btn is-xs' }, [icon('save'), h('span', {}, t('toolbar.save', 'Save'))]);
  saveBtn.addEventListener('click', saveFile);

  const exportHtmlBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('download'),
    h('span', {}, t('toolbar.export', 'Export HTML')),
  ]);
  exportHtmlBtn.addEventListener('click', exportStandaloneHtml);

  const printBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('printer'),
    h('span', {}, t('toolbar.print', 'Print / PDF')),
  ]);
  printBtn.addEventListener('click', async () => {
    await refreshRenderedSlides(); // the text typed in the last moment
    window.print();
  });

  // The paper gets every slide; the window shows only one. The events also come for the browser's own print command.
  const paper = h('div', { class: 'nx-present-print' });
  const fillPaper = () => {
    if (ctx.window?.isFocused === false) return;
    paper.replaceChildren(...renderedSlidesHtml.map((_, i) => slideElement(i)));
    document.body.append(paper);
  };
  window.addEventListener('beforeprint', fillPaper, { signal: ctx.signal });
  window.addEventListener('afterprint', () => paper.remove(), { signal: ctx.signal });

  // Present & Presenter mode buttons
  const presentBtn = h('button', { class: 'nx-btn is-xs is-primary' }, [
    icon('play'),
    h('span', {}, t('toolbar.present', 'Present')),
  ]);
  presentBtn.addEventListener('click', launchFullscreenSlideShow);

  const presenterModeBtn = h('button', { class: 'nx-btn is-xs' }, [
    icon('tv'),
    h('span', {}, t('toolbar.presenterMode', 'Presenter Mode')),
  ]);
  presenterModeBtn.addEventListener('click', openPresenterMode);

  // Theme selector
  const themeContainer = h('div', { class: 'nx-present-group' }, [
    h('span', { style: 'font-size: 11px;' }, t('toolbar.theme', 'Theme')),
  ]);
  const themeSelect = /** @type {HTMLSelectElement} */ (
    h('select', { 'aria-label': t('toolbar.theme'), class: 'nx-select is-xs' }, [
      ...Object.values(PRESENT_THEMES).map((th) => h('option', { value: th.id }, th.name[ctx.i18n.locale])),
    ])
  );
  themeSelect.value = doc.theme;
  themeSelect.addEventListener('change', () => {
    doc.theme = themeSelect.value;
    updateStatus(true);
    renderCurrentSlide();
  });
  themeContainer.appendChild(themeSelect);

  // Aspect ratio selector
  const ratioContainer = h('div', { class: 'nx-present-group' }, [
    h('span', { style: 'font-size: 11px;' }, t('toolbar.ratio', 'Ratio')),
  ]);
  const ratioSelect = /** @type {HTMLSelectElement} */ (
    h('select', { 'aria-label': t('toolbar.ratio'), class: 'nx-select is-xs' }, [
      h('option', { value: '16:9' }, '16:9'),
      h('option', { value: '4:3' }, '4:3'),
    ])
  );
  ratioSelect.value = doc.aspectRatio;
  ratioSelect.addEventListener('change', () => {
    doc.aspectRatio = ratioSelect.value;
    updateStatus(true);
    renderCurrentSlide();
  });
  ratioContainer.appendChild(ratioSelect);

  // Template selector
  const templateContainer = h('div', { class: 'nx-present-group' }, [
    h('span', { style: 'font-size: 11px;' }, t('toolbar.template', 'Template')),
  ]);
  const templateSelect = /** @type {HTMLSelectElement} */ (
    h('select', { 'aria-label': t('toolbar.template'), class: 'nx-select is-xs' }, [
      h('option', { value: '' }, t('toolbar.loadTemplate')),
      ...Object.values(PRESENT_TEMPLATES).map((tpl) => h('option', { value: tpl.id }, tpl.title[ctx.i18n.locale])),
    ])
  );
  templateSelect.addEventListener('change', async () => {
    const chosen = templateSelect.value;
    if (!chosen || !(chosen in PRESENT_TEMPLATES)) return;
    templateSelect.value = '';
    const ok = await ctx.dialog.confirm(t('dialog.confirmTemplate'));
    if (!ok) return;
    doc.source = PRESENT_TEMPLATES[chosen].markdown;
    textarea.value = doc.source;
    updateStatus(true);
    await refreshRenderedSlides();
  });
  templateContainer.appendChild(templateSelect);

  toolbar.append(
    h('div', { class: 'nx-present-group' }, [newBtn, openBtn, saveBtn, exportHtmlBtn, printBtn, statusLabel]),
    h('div', { class: 'nx-present-group' }, [presentBtn, presenterModeBtn]),
    h('div', { class: 'nx-present-group' }, [themeContainer, ratioContainer, templateContainer]),
  );

  // ─── File Persistence & Standalone HTML ──────────────────────────────────
  async function saveFile() {
    const path =
      currentPath ?? (await ctx.dialog.saveFile({ suggestedName: `${doc.title || 'presentation'}.npresent` }));
    if (!path) return;
    try {
      if (!(await file.mayWrite(path))) return;
      isDirty = false; // a change during the save sets it again
      // A Markdown file stays Markdown (theme and ratio are only kept in .npresent files).
      await file.write(path, /\.(md|markdown)$/i.test(path) ? doc.source : serializePresentDoc(doc));
    } catch (error) {
      ctx.log.warn('Could not save the file', error);
      updateStatus(true);
      void ctx.dialog.alert(t('dialog.saveFailed', { name: path.split('/').pop() }));
      return;
    }
    const moved = path !== currentPath;
    currentPath = path;
    updateStatus(isDirty);
    if (moved) void refreshRenderedSlides(); // pictures are found from the folder of the file
    ctx.notify({ title: t('export.saved', 'Presentation saved successfully') });
  }

  /** @param {string} filePath @returns {Promise<boolean>} false if it cannot be opened */
  async function loadFile(filePath) {
    try {
      const isMarkdown = /\.(md|markdown)$/i.test(filePath);
      doc = await file.read(filePath, (text) => parsePresentDoc(isMarkdown ? text : checkDocument(text, 'source')));
      currentPath = filePath;
      textarea.value = doc.source;
      themeSelect.value = doc.theme;
      ratioSelect.value = doc.aspectRatio;
      currentSlideIndex = 0;
      updateStatus(false);
      await refreshRenderedSlides();
      return true;
    } catch (error) {
      ctx.log.warn('Could not open the file', error);
      void ctx.dialog.alert(t('dialog.openFailed', { name: filePath.split('/').pop() }));
      return false;
    }
  }

  async function exportStandaloneHtml() {
    try {
      await refreshRenderedSlides(); // the text typed in the last moment
      const htmlContent = generateStandaloneHtml(doc, renderedSlidesHtml);
      const path = await ctx.dialog.saveFile({ suggestedName: `${doc.title || 'presentation'}.html` });
      if (typeof path === 'string') {
        await fs.writeFile(path, htmlContent);
        ctx.notify({ title: t('export.htmlSaved', 'Standalone HTML presentation exported') });
      }
    } catch (err) {
      ctx.dialog.alert(t('export.htmlFailed', { error: err.message }));
    }
  }

  function handleKeyDown(e) {
    // Only keys pressed inside this window: the listener is on `window`, and other apps, the
    // palette or a focused editor must not change slides or start the slideshow ("F").
    const owner =
      (isPresenterOpen ? currentPreviewEl.closest('.nx-modal') : container.closest('.nx-window')) ?? container;
    if (!(e.target instanceof Node) || !owner.contains(e.target)) return;
    if (e.target instanceof HTMLElement && e.target.isContentEditable) return;
    // If typing in any input or textarea, don't capture navigation keys
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveFile();
      }
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveFile();
      return;
    }

    // The browser's own shortcuts (Ctrl+P, Ctrl+F), the keys of a list, and Space on a button keep their work.
    if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLSelectElement) return;
    if (e.key === ' ' && e.target instanceof HTMLButtonElement) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown') {
      e.preventDefault();
      nextSlide();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Backspace') {
      e.preventDefault();
      prevSlide();
    } else if (e.key === 'Home') {
      e.preventDefault();
      goToSlide(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      goToSlide(parsedSlides.length - 1);
    } else if (isPresenterOpen) {
      return; // F and P open a view from the window only
    } else if (e.key.toLowerCase() === 'f') {
      e.preventDefault();
      launchFullscreenSlideShow();
    } else if (e.key.toLowerCase() === 'p') {
      e.preventDefault();
      openPresenterMode();
    }
  }

  window.addEventListener('keydown', handleKeyDown, { signal: ctx.signal });
  ctx.window?.onResize(fitSlide);

  // ─── Assembly & Initial Refresh ──────────────────────────────────────────
  const root = h('div', { class: 'nx-present' }, [
    toolbar,
    h('div', { class: 'nx-present-workspace nx-side-split' }, [editorPanel, previewPanel]),
  ]);
  container.appendChild(root);

  await refreshRenderedSlides();

  if (restored?.dirty) updateStatus(true);
  else if (currentPath && !(await loadFile(currentPath))) currentPath = null;

  return {
    canClose: mayDiscard,
    saveState: () => ({ doc: serializePresentDoc(doc), path: currentPath, dirty: isDirty, fileMark: file.mark() }),
    unmount() {
      stopTimer();
      paper.remove();
      window.removeEventListener('keydown', handleKeyDown);
    },
  };
}
