// QuizSpark Web — UI Renderer & Event Controller (1:1 port of MainActivity + all Compose Screens)
(() => {
  const Store = window.QuizStore;
  const I = window.Icons;
  const AI = window.AiExplanationClient;

  const CHAPTER_ACCENTS = ['#58CC02', '#1CB0F6', '#FF9600', '#CE82FF'];

  let modalState = null; // { type: 'paste'|'template'|'ai'|'support'|'delete'|'settings'|'jump', data?: any }
  let isFlyingEasy = false;
  let lastRenderedTab = -1;
  let lastRenderedQuizQId = null;

  const esc = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const typeLabel = (type) => {
    if (type === 'MULTIPLE') return '多选题';
    if (type === 'TRUE_FALSE') return '判断题';
    return '单选题';
  };

  const letters = (indices) => indices.map(i => String.fromCharCode(65 + i)).join('、');

  function vibrate(ms = 10) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
  }

  // ==================== Image hydration (IndexedDB idb:// -> Blob URL) ====================
  function hydrateImages(root) {
    const imgs = root.querySelectorAll('img[data-img-ref]');
    imgs.forEach(async (img) => {
      const ref = img.getAttribute('data-img-ref');
      if (!ref || img.dataset.hydrated === '1') return;
      img.dataset.hydrated = '1';
      const url = await window.QuizStorage.getImageUrl(ref);
      if (url) img.src = url;
    });
  }

  // ==================== Bottom Nav ====================
  function renderBottomNav(state) {
    const nav = document.getElementById('bottom-nav');
    if (state.activeSession) {
      nav.classList.add('hidden');
      return;
    }
    nav.classList.remove('hidden');
    const wrongCount = Store.getWrongQuestions().length;
    const favCount = Store.getFavoriteQuestions().length;

    const items = [
      { tab: 0, label: '刷题', icon: I.book(22), badge: 0, badgeColor: '' },
      { tab: 1, label: '错题本', icon: I.errorOutline(22), badge: wrongCount, badgeColor: 'var(--red)' },
      { tab: 2, label: '收藏', icon: I.star(21), badge: favCount, badgeColor: 'var(--orange)' },
      { tab: 3, label: '题库管理', icon: I.folder(22), badge: 0, badgeColor: '' }
    ];

    nav.innerHTML = items.map(it => `
      <button class="nav-item ${state.currentTab === it.tab ? 'active' : ''}" data-tab="${it.tab}" type="button">
        <span class="nav-pill">
          ${it.icon}
          ${it.badge > 0 ? `<span class="nav-badge" style="background:${it.badgeColor}">${it.badge > 99 ? '99+' : it.badge}</span>` : ''}
        </span>
        <span>${it.label}</span>
      </button>
    `).join('');

    nav.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = Number(btn.dataset.tab);
        if (tab !== state.currentTab) Store.setTab(tab);
      });
    });
  }

  // ==================== Tab 0: Home Screen ====================
  function renderHome(container, state) {
    const bank = Store.getSelectedBank();
    const chapters = Store.getChapterSummariesForSelectedBank();

    let html = `
      <div class="h-scroll">
        ${state.banks.map(b => `
          <button class="bank-chip ${bank && b.id === bank.id ? 'active' : ''}" data-select-bank="${esc(b.id)}" type="button">
            ${esc(b.name)}
          </button>
        `).join('')}
        <button class="bank-chip import-chip" data-go-import="1" type="button">
          ${I.upload(16)} 导入题库
        </button>
      </div>
    `;

    if (!bank) {
      html += `
        <div class="card strong empty-card">
          <div class="empty-circle" style="background: var(--green-soft); color: var(--green);">${I.sparkle(36)}</div>
          <h2 class="empty-title">还没有题库</h2>
          <p class="empty-sub">导入你的 JSON、CSV 或 ZIP 图文题库，自动识别章节，立即开启丝滑刷题！</p>
          <div style="height:18px"></div>
          <button class="duo-btn full" data-go-import="1" type="button">去导入题库</button>
        </div>
      `;
    } else {
      const activeTotal = chapters.reduce((s, c) => s + c.activeCount, 0);
      const masteredTotal = chapters.reduce((s, c) => s + c.masteredCount, 0);
      const easyTotal = chapters.reduce((s, c) => s + c.easyCount, 0);
      const progressPct = activeTotal === 0 ? 100 : Math.min(100, Math.max(masteredTotal > 0 ? 6 : 0, (masteredTotal / activeTotal) * 100));

      html += `
        <div class="card strong">
          <div class="hero-header">
            <div class="flex-1">
              <h2 class="hero-title">${esc(bank.name)}</h2>
              ${bank.description ? `<p class="hero-desc">${esc(bank.description)}</p>` : ''}
            </div>
            <span class="tag purple" style="padding:4px 8px;font-size:12px;">已斩 ${easyTotal} 题</span>
          </div>

          <div style="height:14px"></div>
          <div class="row-between" style="font-size:12px;margin-bottom:6px;">
            <span style="color:var(--text-secondary);font-weight:600;">当前题库进度（已自动过滤简单题）</span>
            <span style="color:var(--green-dark);font-weight:800;font-size:13px;">${masteredTotal} / ${activeTotal}</span>
          </div>
          <div class="duo-progress">
            <div class="duo-progress-fill" style="width:${progressPct}%;"></div>
          </div>

          <div style="height:14px"></div>
          <div class="mode-toggle-row">
            <button class="mode-chip ${state.orderMode === 'SEQUENTIAL' ? 'active-blue' : ''}" data-order="SEQUENTIAL" type="button">
              ${I.listNum(17)} 顺序
            </button>
            <button class="mode-chip ${state.orderMode === 'RANDOM' ? 'active-blue' : ''}" data-order="RANDOM" type="button">
              ${I.shuffle(17)} 随机
            </button>
          </div>

          <div style="height:8px"></div>
          <div class="mode-toggle-row">
            <button class="mode-chip ${!state.reciteMode ? 'active-green' : ''}" data-recite="0" type="button">
              ${I.editNote(17)} 答题模式
            </button>
            <button class="mode-chip ${state.reciteMode ? 'active-orange' : ''}" data-recite="1" type="button">
              ${I.menuBook(17)} 背题模式
            </button>
          </div>

          <div style="height:14px"></div>
          <button class="duo-btn full ${state.reciteMode ? 'orange' : ''}" data-start-all="1" ${activeTotal <= 0 ? 'disabled' : ''} type="button">
            ${state.reciteMode ? I.menuBook(19) : I.play(19)}
            <span>${activeTotal <= 0 ? '全部题目已斩除' : state.reciteMode ? `开始整库背题 (${activeTotal} 题)` : `开始整库刷题 (${activeTotal} 题)`}</span>
          </button>
        </div>

        <div class="section-header">
          <h3 class="section-title">章节目录</h3>
          <span style="font-size:13px;font-weight:700;color:var(--blue);">共 ${chapters.length} 个章节</span>
        </div>

        ${chapters.map((ch, idx) => {
          const accent = CHAPTER_ACCENTS[idx % CHAPTER_ACCENTS.length];
          const pct = ch.activeCount === 0 ? 100 : Math.min(100, Math.max(ch.masteredCount > 0 ? 6 : 0, (ch.masteredCount / ch.activeCount) * 100));
          const btnText = ch.activeCount <= 0 ? '已斩完' : state.reciteMode ? '背本章' : '刷本章';
          return `
            <div class="card chapter-card">
              <div class="row gap-12">
                <div class="chapter-index-box" style="background:${accent}26;color:${accent};">${idx + 1}</div>
                <div class="flex-1">
                  <div class="chapter-name">${esc(ch.name)}</div>
                  <div class="chapter-meta">
                    <span style="font-weight:500;">可刷 ${ch.activeCount}/${ch.totalCount} 题</span>
                    ${ch.wrongCount > 0 ? `<span style="color:var(--red);font-weight:700;display:inline-flex;align-items:center;gap:2px;">${I.errorOutline(13)} ${ch.wrongCount} 错题</span>` : ''}
                    ${ch.easyCount > 0 ? `<span style="color:var(--purple-dark);font-weight:700;">已斩 ${ch.easyCount}</span>` : ''}
                  </div>
                </div>
              </div>
              <div style="height:12px"></div>
              <div class="row gap-12">
                <div class="duo-progress sm flex-1">
                  <div class="duo-progress-fill" style="width:${pct}%;background:${accent};"></div>
                </div>
                <button class="duo-outline-btn sm" style="min-width:84px;--ob-border:${ch.activeCount > 0 ? accent : 'var(--border-strong)'};--ob-bg:${ch.activeCount > 0 ? accent + '1A' : 'var(--bg)'};--ob-fg:${ch.activeCount > 0 ? accent : 'var(--text-muted)'};" data-start-chapter="${esc(ch.name)}" ${ch.activeCount <= 0 ? 'disabled' : ''} type="button">
                  ${btnText}
                </button>
              </div>
            </div>
          `;
        }).join('')}
      `;
    }

    container.innerHTML = html;
    container.querySelectorAll('[data-select-bank]').forEach(el => {
      el.addEventListener('click', () => Store.selectBank(el.dataset.selectBank));
    });
    container.querySelectorAll('[data-go-import]').forEach(el => {
      el.addEventListener('click', () => Store.setTab(3));
    });
    container.querySelectorAll('[data-order]').forEach(el => {
      el.addEventListener('click', () => Store.setOrderMode(el.dataset.order));
    });
    container.querySelectorAll('[data-recite]').forEach(el => {
      el.addEventListener('click', () => Store.setReciteMode(el.dataset.recite === '1'));
    });
    container.querySelector('[data-start-all]')?.addEventListener('click', () => {
      vibrate(8);
      Store.startBankQuiz(null);
    });
    container.querySelectorAll('[data-start-chapter]').forEach(el => {
      el.addEventListener('click', () => {
        vibrate(8);
        Store.startBankQuiz(el.dataset.startChapter);
      });
    });
  }

  // ==================== Tab 1: Mistakes Screen ====================
  function renderGroupedCollection(container, state, opts) {
    const {
      title, subtitle, items, accentName, selectedBankIdKey, expandedKey,
      emptyTitle, emptySub, emptyIcon, onPractice, renderCard, onSelectFilter, onToggleExpand
    } = opts;

    const bankNameById = Object.fromEntries(state.banks.map(b => [b.id, b.name]));
    const groups = new Map();
    for (const q of items) {
      if (!groups.has(q.bankId)) groups.set(q.bankId, []);
      groups.get(q.bankId).push(q);
    }
    const bankIds = Array.from(groups.keys());
    let selectedBankId = state[selectedBankIdKey];
    if (selectedBankId && !groups.has(selectedBankId)) {
      selectedBankId = null;
      state[selectedBankIdKey] = null;
    }

    let html = `
      <div>
        <h1 class="page-title">${esc(title)}</h1>
        <p class="page-subtitle">${esc(subtitle)}</p>
      </div>
    `;

    if (items.length === 0) {
      html += `
        <div class="card empty-card">
          <div class="empty-circle" style="background:${accentName === 'red' ? 'var(--green-soft)' : 'var(--orange-light)'};color:${accentName === 'red' ? 'var(--green)' : 'var(--orange)'};">
            ${emptyIcon}
          </div>
          <h2 class="empty-title">${esc(emptyTitle)}</h2>
          <p class="empty-sub">${esc(emptySub)}</p>
        </div>
      `;
      container.innerHTML = html;
      return;
    }

    const activeList = selectedBankId ? (groups.get(selectedBankId) || []) : items;
    const selectedBankName = selectedBankId ? (bankNameById[selectedBankId] || '未知题库') : null;
    const isRed = accentName === 'red';

    html += `
      <div class="card compact ${isRed ? 'accent-red' : 'accent-orange'}">
        <div style="font-size:14px;font-weight:700;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${esc(selectedBankName || (isRed ? '全部题库待消灭错题' : '全部题库已收藏'))}
        </div>
        <div style="font-size:21px;font-weight:800;color:${isRed ? 'var(--red)' : 'var(--orange-dark)'};margin-top:2px;">
          ${selectedBankId ? `${activeList.length} 题` : `${items.length} 题 · ${bankIds.length} 个题库`}
        </div>
        <div style="height:12px"></div>
        <div class="row gap-10">
          <button class="duo-btn h46 ${accentName}" style="flex:1.3;" data-practice-all="0" type="button">
            ${I.play(18)} ${selectedBankId ? (isRed ? '顺序重练本题库' : '顺序刷本题库') : (isRed ? '顺序重练全部' : '顺序刷全部')}
          </button>
          <button class="duo-outline-btn h46 ${accentName}" style="flex:0.9;height:46px;border-radius:16px;--ob-depth:4px;" data-practice-all="1" type="button">
            ${I.shuffle(17)} ${isRed ? '随机重练' : '随机刷'}
          </button>
        </div>
      </div>
    `;

    if (bankIds.length > 1) {
      html += `
        <div class="h-scroll">
          <button class="filter-chip ${accentName} ${!selectedBankId ? 'active' : ''}" data-filter-bank="" type="button">全部 (${items.length})</button>
          ${bankIds.map(bId => `
            <button class="filter-chip ${accentName} ${selectedBankId === bId ? 'active' : ''}" data-filter-bank="${esc(bId)}" type="button">
              ${esc(bankNameById[bId] || '未知题库')} (${groups.get(bId).length})
            </button>
          `).join('')}
        </div>
      `;
    }

    const displayedIds = selectedBankId ? [selectedBankId] : bankIds;
    for (const bId of displayedIds) {
      const qs = groups.get(bId) || [];
      const bName = bankNameById[bId] || '未知题库';
      const canToggle = !selectedBankId && bankIds.length > 1;
      const isExpanded = !canToggle ? true : !!state[expandedKey][bId];

      html += `
        <div class="bank-group-header ${isExpanded ? (isRed ? 'expanded-red' : 'expanded-orange') : ''}" data-toggle-bank="${esc(bId)}" data-can-toggle="${canToggle ? '1' : '0'}">
          <div class="row gap-8 flex-1">
            <span style="color:${isRed ? 'var(--red)' : 'var(--orange-dark)'};display:flex;">${I.book(18)}</span>
            <div class="flex-1">
              <div style="font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(bName)}</div>
              <div style="font-size:12px;font-weight:600;color:${isRed ? 'var(--red)' : 'var(--orange-dark)'};">${qs.length} 道${isRed ? '错题' : '收藏题'}</div>
            </div>
          </div>
          <button class="duo-outline-btn xs ${accentName}" style="min-width:68px;" data-practice-bank="${esc(bId)}" type="button">${isRed ? '重练' : '刷题'}</button>
          ${canToggle ? `<span style="color:var(--text-secondary);display:flex;">${isExpanded ? I.expandLess(20) : I.expandMore(20)}</span>` : ''}
        </div>
      `;
      if (isExpanded) {
        html += qs.map(renderCard).join('');
      }
    }

    container.innerHTML = html;

    container.querySelectorAll('[data-practice-all]').forEach(el => {
      el.addEventListener('click', () => onPractice(selectedBankId, el.dataset.practiceAll === '1'));
    });
    container.querySelectorAll('[data-practice-bank]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onPractice(el.dataset.practiceBank, false);
      });
    });
    container.querySelectorAll('[data-filter-bank]').forEach(el => {
      el.addEventListener('click', () => {
        const val = el.dataset.filterBank || null;
        onSelectFilter(val && val === selectedBankId ? null : val);
      });
    });
    container.querySelectorAll('[data-toggle-bank]').forEach(el => {
      if (el.dataset.canToggle !== '1') return;
      el.addEventListener('click', () => onToggleExpand(el.dataset.toggleBank));
    });
  }

  function renderMistakes(container, state) {
    renderGroupedCollection(container, state, {
      title: '错题本',
      subtitle: '按题库分类整理 · 随时可手动移出',
      items: Store.getWrongQuestions(),
      accentName: 'red',
      selectedBankIdKey: 'mistakesSelectedBankId',
      expandedKey: 'mistakesExpanded',
      emptyTitle: '错题本干干净净！',
      emptySub: '目前没有待攻克的错题，继续保持这份手感吧！',
      emptyIcon: I.checkCircle(42),
      onPractice: (bankId, random) => Store.startMistakesQuizByBank(bankId, random),
      onSelectFilter: (bankId) => { state.mistakesSelectedBankId = bankId; Store.emit(); },
      onToggleExpand: (bankId) => { state.mistakesExpanded[bankId] = !state.mistakesExpanded[bankId]; Store.emit(); },
      renderCard: (q) => `
        <div class="q-list-card">
          <div class="row-between gap-6">
            <div class="row gap-6 flex-1" style="flex-wrap:wrap;">
              <span class="tag red">错 ${state.progress.wrongCounts[q.id] || 1} 次</span>
              <span class="tag green">答案：${letters(q.answers)}</span>
              ${q.images?.length ? '<span class="tag blue">含图</span>' : ''}
            </div>
            <button class="icon-btn" data-remove-wrong="${esc(q.id)}" title="移出错题本" type="button" style="color:var(--text-muted);">${I.trash(18)}</button>
          </div>
          ${q.chapter ? `<div style="font-size:11px;font-weight:600;color:var(--text-muted);margin-top:4px;">${esc(q.chapter)}</div>` : ''}
          <p class="q-list-stem">${esc(q.stem)}</p>
          ${q.explanation ? `<p class="q-list-exp">解析：${esc(q.explanation)}</p>` : ''}
        </div>
      `
    });
    container.querySelectorAll('[data-remove-wrong]').forEach(el => {
      el.addEventListener('click', () => Store.removeWrongQuestion(el.dataset.removeWrong));
    });
  }

  function renderFavorites(container, state) {
    renderGroupedCollection(container, state, {
      title: '题目收藏',
      subtitle: '按题库分类整理 · 重点难题集中复习',
      items: Store.getFavoriteQuestions(),
      accentName: 'orange',
      selectedBankIdKey: 'favoritesSelectedBankId',
      expandedKey: 'favoritesExpanded',
      emptyTitle: '还没有收藏题目',
      emptySub: '刷题时点击右上角小星星即可收藏重点题目！',
      emptyIcon: I.starOutline(42),
      onPractice: (bankId, random) => Store.startFavoritesQuizByBank(bankId, random),
      onSelectFilter: (bankId) => { state.favoritesSelectedBankId = bankId; Store.emit(); },
      onToggleExpand: (bankId) => { state.favoritesExpanded[bankId] = !state.favoritesExpanded[bankId]; Store.emit(); },
      renderCard: (q) => `
        <div class="q-list-card">
          <div class="row-between gap-6">
            <div class="row gap-6 flex-1" style="flex-wrap:wrap;">
              <span class="tag blue">${typeLabel(q.type)}</span>
              <span class="tag green">答案：${letters(q.answers)}</span>
              ${q.images?.length ? '<span class="tag blue">含图</span>' : ''}
            </div>
            <button class="icon-btn" data-unfav="${esc(q.id)}" title="取消收藏" type="button" style="color:var(--orange);">${I.star(19)}</button>
          </div>
          ${q.chapter ? `<div style="font-size:11px;font-weight:600;color:var(--text-muted);margin-top:4px;">${esc(q.chapter)}</div>` : ''}
          <p class="q-list-stem">${esc(q.stem)}</p>
          ${q.explanation ? `<p class="q-list-exp">解析：${esc(q.explanation)}</p>` : ''}
        </div>
      `
    });
    container.querySelectorAll('[data-unfav]').forEach(el => {
      el.addEventListener('click', () => Store.toggleFavorite(el.dataset.unfav));
    });
  }

  // ==================== Tab 3: Manage Screen ====================
  function renderManage(container, state) {
    const easyQuestions = Store.getEasySkippedQuestions();
    const aiCfg = state.progress.aiConfig;
    const aiOk = AI.isConfigured(aiCfg);
    const selectedBank = Store.getSelectedBank();

    container.innerHTML = `
      <div>
        <h1 class="page-title">题库与斩题管理</h1>
        <p class="page-subtitle">导入 JSON / CSV / ZIP图文包 · 管理已斩简单题</p>
      </div>

      <div class="card strong">
        <div style="font-size:17px;font-weight:800;">导入自定义题库</div>
        <div style="font-size:13px;color:var(--text-secondary);margin:4px 0 14px 0;line-height:1.45;">
          自动识别章节与图文，支持 .json / .csv 以及带图片文件夹的 .zip 图文题库包。数据全部保存在本机浏览器，支持离线刷题。
        </div>
        <button class="duo-btn blue full" data-pick-file="1" type="button">
          ${I.upload(19)} 从本地文件导入 (.json / .csv / .zip)
        </button>
        <div style="height:10px"></div>
        <div class="hint-box">
          iPhone 安装指南：在 Safari 中打开本页 → 点击底部分享按钮 → 选择「添加到主屏幕」，即可像原生 App 一样全屏离线刷题！
        </div>
        <div style="height:10px"></div>
        <div class="mode-toggle-row">
          <button class="duo-outline-btn green" data-open-paste="1" type="button">${I.paste(16)} 粘贴文本导入</button>
          <button class="duo-outline-btn orange" data-open-template="1" type="button">${I.doc(16)} 查看导入模板</button>
        </div>
      </div>

      <div class="card strong">
        <div style="font-size:16px;font-weight:800;margin-bottom:10px;">刷题偏好设置</div>

        <div class="setting-row" data-toggle-autonext="1">
          <div class="flex-1">
            <div class="setting-title">答对自动跳转下一题</div>
            <div class="setting-sub">选对后自动滑入下一题，答错仍停留看解析</div>
          </div>
          <button class="duo-switch ${state.progress.autoNextOnCorrect ? 'on' : ''}" type="button" aria-label="答对自动跳转下一题"></button>
        </div>

        <div class="divider"></div>

        <div class="setting-row" data-toggle-sound="1">
          <div class="flex-1">
            <div class="setting-title">刷题音效</div>
            <div class="setting-sub">答对叮咚、连击升调、答错提示与通关音效</div>
          </div>
          <button class="duo-switch ${state.progress.soundEnabled ? 'on' : ''}" type="button" aria-label="刷题音效"></button>
        </div>

        <div class="divider"></div>

        <div class="setting-row" data-open-ai="1">
          <div class="flex-1">
            <div class="setting-title">AI 自动解析 API</div>
            <div class="setting-sub" style="color:${aiOk ? 'var(--green-dark)' : 'var(--text-secondary)'};">
              ${aiOk ? `已配置 · ${esc(aiCfg.model)}` : '接入 DeepSeek / 千问 / OpenAI 等自定义 API'}
            </div>
          </div>
          <span class="tag blue" style="padding:5px 10px;font-size:12px;">${aiOk ? '修改' : '配置'}</span>
        </div>
      </div>

      <div class="card compact accent-purple">
        <div class="row-between" style="cursor:pointer;" data-toggle-easy="1">
          <div class="row gap-8">
            <span style="color:var(--purple-dark);display:flex;">${I.cut(20)}</span>
            <div>
              <div style="font-size:16px;font-weight:800;">已斩简单题 (${easyQuestions.length})</div>
              <div style="font-size:12px;color:var(--text-secondary);">刷题时自动跳过，随时可点此恢复</div>
            </div>
          </div>
          <span style="color:var(--text-secondary);display:flex;">${state.expandEasyList ? I.expandLess(22) : I.expandMore(22)}</span>
        </div>
        ${state.expandEasyList ? `
          <div style="margin-top:12px;display:flex;flex-direction:column;gap:8px;">
            ${easyQuestions.length === 0 ? `
              <div style="font-size:13px;color:var(--text-secondary);">暂无已斩除的题目。在答题页点击「太简单了」即可剔除简单题。</div>
            ` : `
              <div style="display:flex;justify-content:flex-end;">
                <button class="text-btn purple" data-restore-all="1" type="button">${I.restore(15)} 全部恢复到题库</button>
              </div>
              ${easyQuestions.map(q => `
                <div class="easy-item">
                  <div class="flex-1">
                    <div style="font-size:11px;font-weight:700;color:var(--purple-dark);">${esc(q.chapter)}</div>
                    <div style="font-size:13px;font-weight:600;color:var(--text-primary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${esc(q.stem)}</div>
                  </div>
                  <button class="text-btn purple" data-restore-one="${esc(q.id)}" type="button">恢复</button>
                </div>
              `).join('')}
            `}
          </div>
        ` : ''}
      </div>

      <div class="section-header">
        <h3 class="section-title">我的题库 (${state.banks.length})</h3>
        ${selectedBank ? `<button class="text-btn orange" data-reset-bank="1" type="button">${I.restore(15)} 重置当前进度</button>` : ''}
      </div>

      ${state.banks.map(b => `
        <div class="card compact">
          <div class="row-between gap-8">
            <div class="flex-1">
              <div style="font-size:15px;font-weight:800;">${esc(b.name)}</div>
              <div style="font-size:12px;color:var(--text-secondary);margin-top:3px;">共 ${b.questions.length} 题 · ${Store.getBankChapters(b).length} 个章节</div>
            </div>
            <button class="icon-btn" style="color:var(--red);" data-delete-bank="${esc(b.id)}" title="删除题库" type="button">${I.trash(20)}</button>
          </div>
        </div>
      `).join('')}

      <div class="card compact accent-red" style="cursor:pointer;" data-open-support="1">
        <div class="row-between gap-8">
          <div class="row gap-10 flex-1">
            <span style="color:var(--red);display:flex;">${I.heart(22)}</span>
            <div class="flex-1">
              <div style="font-size:15px;font-weight:800;">支持作者 XD</div>
              <div style="font-size:12px;color:var(--text-secondary);">觉得好用？请作者喝杯奶茶，祝你逢考必过！</div>
            </div>
          </div>
          <span class="tag red" style="padding:5px 10px;font-size:12px;">赞赏</span>
        </div>
      </div>
    `;

    container.querySelector('[data-pick-file]')?.addEventListener('click', () => {
      const input = document.getElementById('file-input');
      input.value = '';
      input.click();
    });
    container.querySelector('[data-open-paste]')?.addEventListener('click', () => openModal('paste'));
    container.querySelector('[data-open-template]')?.addEventListener('click', () => openModal('template'));
    container.querySelector('[data-open-ai]')?.addEventListener('click', () => openModal('ai'));
    container.querySelector('[data-open-support]')?.addEventListener('click', () => openModal('support'));
    container.querySelector('[data-toggle-autonext]')?.addEventListener('click', () => Store.toggleAutoNext());
    container.querySelector('[data-toggle-sound]')?.addEventListener('click', () => Store.toggleSound());
    container.querySelector('[data-toggle-easy]')?.addEventListener('click', () => {
      state.expandEasyList = !state.expandEasyList;
      Store.emit();
    });
    container.querySelector('[data-restore-all]')?.addEventListener('click', () => Store.restoreAllEasyQuestions());
    container.querySelectorAll('[data-restore-one]').forEach(el => {
      el.addEventListener('click', () => Store.restoreEasyQuestion(el.dataset.restoreOne));
    });
    container.querySelector('[data-reset-bank]')?.addEventListener('click', () => Store.resetSelectedBankProgress());
    container.querySelectorAll('[data-delete-bank]').forEach(el => {
      el.addEventListener('click', () => {
        const target = state.banks.find(b => b.id === el.dataset.deleteBank);
        if (target) openModal('delete', target);
      });
    });
  }

  // ==================== Full-screen Quiz Session ====================
  function renderQuiz(state) {
    const overlay = document.getElementById('quiz-overlay');
    const s = state.activeSession;
    if (!s) {
      overlay.classList.add('hidden');
      overlay.setAttribute('aria-hidden', 'true');
      lastRenderedQuizQId = null;
      return;
    }
    overlay.classList.remove('hidden');
    overlay.setAttribute('aria-hidden', 'false');

    if (s.isFinished) {
      const answered = s.correctCount + s.wrongCount;
      const accuracy = answered === 0 ? 100 : Math.round((s.correctCount * 100) / answered);
      overlay.innerHTML = `
        <div class="finish-view">
          <div class="trophy-circle">${I.trophy(62)}</div>
          <h1 style="font-size:26px;font-weight:800;margin:0;">本轮刷题完成！</h1>
          <p style="font-size:15px;color:var(--text-secondary);margin:6px 0 0 0;">${esc(s.title)}</p>
          <div class="metrics-grid">
            <div class="metric-card" style="border-color:rgba(88,204,2,0.4);">
              <div class="metric-value" style="color:var(--green);">${accuracy}%</div>
              <div class="metric-label">正确率</div>
            </div>
            <div class="metric-card" style="border-color:rgba(255,150,0,0.4);">
              <div class="metric-value" style="color:var(--orange);">${s.maxSessionStreak}</div>
              <div class="metric-label">最高连击</div>
            </div>
            <div class="metric-card" style="border-color:rgba(165,104,204,0.4);">
              <div class="metric-value" style="color:var(--purple-dark);">${s.easySkippedCount}</div>
              <div class="metric-label">已斩简单</div>
            </div>
          </div>
          <button class="duo-btn full" data-close-quiz="1" type="button">
            ${I.sparkle(19)} 返回继续学习
          </button>
        </div>
      `;
      overlay.querySelector('[data-close-quiz]').addEventListener('click', () => Store.closeSession());
      return;
    }

    const q = s.questions[s.currentIndex];
    if (!q) return;
    const att = Store.attemptFor(s, q.id);
    const isFav = state.progress.favoriteIds.includes(q.id);
    const isInWrong = state.progress.wrongIds.includes(q.id);
    const isAiLoading = state.aiLoadingIds.has(q.id);
    const aiError = state.aiErrors[q.id];
    const aiOk = AI.isConfigured(state.progress.aiConfig);
    const showAnswer = att.isSubmitted || s.isReciteMode;
    const isRecitePreview = s.isReciteMode && !att.isSubmitted;
    const doneCount = Object.values(s.attempts).filter(a => a.isSubmitted || a.isEasySkipped).length;
    const pct = s.questions.length ? Math.min(100, Math.max(doneCount > 0 ? 6 : 0, (doneCount / s.questions.length) * 100)) : 100;
    const isLast = s.currentIndex >= s.questions.length - 1;
    const needMultiSubmit = !s.isReciteMode && q.type === 'MULTIPLE' && !att.isSubmitted && !att.isEasySkipped;
    const animClass = state.lastPageDirection === 'right' ? 'slide-from-right'
      : state.lastPageDirection === 'left' ? 'slide-from-left' : '';
    const isFreshSubmit = state.lastSubmittedOption && state.lastSubmittedOption.questionId === q.id;

    overlay.innerHTML = `
      <div class="quiz-topbar">
        <button class="icon-btn" data-close-quiz="1" aria-label="退出" type="button">${I.close(23)}</button>
        <button class="icon-btn" data-open-settings="1" aria-label="刷题设置" type="button">${I.settings(20)}</button>
        <div class="duo-progress flex-1">
          <div class="duo-progress-fill" style="width:${pct}%;"></div>
        </div>
        ${s.currentStreak >= 2 ? `<span class="streak-badge">${I.flame(14)} ${s.currentStreak}连击</span>` : ''}
        <button class="pill-btn ${s.isReciteMode ? 'recite-on' : ''}" data-toggle-recite="1" type="button">
          ${I.menuBook(14)} 背题
        </button>
        <button class="pill-btn nav-pill-btn" data-open-jump="1" type="button">
          <span style="color:var(--blue);display:flex;">${I.grid(15)}</span>
          ${s.currentIndex + 1}/${s.questions.length}
        </button>
      </div>

      <div class="quiz-scroll" id="quiz-scroll">
        <div class="quiz-page ${animClass}" id="quiz-page">
          <div class="row-between gap-6">
            <div class="row gap-6 flex-1" style="overflow:hidden;">
              <span class="tag blue" style="font-size:12px;padding:4px 8px;">${typeLabel(q.type)}</span>
              <span class="tag neutral" style="font-size:12px;padding:4px 8px;overflow:hidden;text-overflow:ellipsis;">
                ${I.bookmark(12)} <span style="overflow:hidden;text-overflow:ellipsis;">${esc(q.chapter)}</span>
              </span>
            </div>
            <button class="star-btn ${isFav ? 'fav' : ''}" data-toggle-fav="1" aria-label="收藏题目" type="button">
              ${isFav ? I.star(19) : I.starOutline(19)}
            </button>
            <button class="duo-outline-btn sm purple" style="min-width:90px;margin-bottom:2px;" data-too-easy="1" ${att.isEasySkipped ? 'disabled' : ''} type="button">
              ${I.cut(14)} ${att.isEasySkipped ? '已斩除' : '太简单了'}
            </button>
          </div>

          <div class="stem-card">
            <p class="stem-text">${esc(q.stem)}</p>
            ${q.images?.length ? `
              <div class="quiz-img-list">
                ${q.images.map(ref => `<img class="quiz-img" data-img-ref="${esc(ref)}" alt="题目图片" />`).join('')}
              </div>
            ` : ''}
            ${q.type === 'MULTIPLE' && !att.isSubmitted ? `
              <div style="margin-top:6px;font-size:12px;color:var(--blue);font-weight:600;">
                多选题：选择所有正确项后点击底部「确认提交」
              </div>
            ` : ''}
          </div>

          <div style="display:flex;flex-direction:column;gap:10px;">
            ${q.options.map((opt, idx) => {
              const isSelected = att.selectedOptions.includes(idx);
              const isCorrectOpt = q.answers.includes(idx);
              const classes = ['option-card'];
              if (showAnswer) {
                if (isCorrectOpt) {
                  classes.push('correct');
                  if (isFreshSubmit && isSelected) classes.push('correct-pop');
                } else if (isSelected) {
                  classes.push('wrong');
                  if (isFreshSubmit) classes.push('wrong-shake');
                }
              } else if (isSelected) {
                classes.push('selected');
              }
              return `
                <button class="${classes.join(' ')}" data-opt="${idx}" ${showAnswer ? 'disabled' : ''} type="button">
                  <span class="option-badge">
                    ${showAnswer && isCorrectOpt ? I.check(18) : String.fromCharCode(65 + idx)}
                  </span>
                  <span class="option-text">${esc(opt)}</span>
                </button>
              `;
            }).join('')}
          </div>

          ${showAnswer ? renderFeedbackCard(q, att, isRecitePreview, isInWrong, isAiLoading, aiError, aiOk, s.currentStreak) : ''}
        </div>
      </div>

      <div class="quiz-bottombar">
        <div class="prev-col">
          <button class="duo-outline-btn h48" style="width:100%;" data-prev-q="1" ${s.currentIndex <= 0 ? 'disabled' : ''} type="button">
            ${I.arrowLeft(18)} 上一题
          </button>
        </div>
        <div class="next-col">
          ${needMultiSubmit ? `
            <button class="duo-btn h48 blue full" data-submit-multi="1" ${att.selectedOptions.length === 0 ? 'disabled' : ''} type="button">
              ${att.selectedOptions.length === 0 ? '请选择多选答案' : `确认提交 (已选 ${att.selectedOptions.length} 项)`}
            </button>
          ` : `
            <button class="duo-btn h48 full ${att.isSubmitted && !att.isCorrect ? 'red' : ''}" data-next-q="1" type="button">
              <span>${isLast ? '完成本轮练习' : '下一题'}</span>
              ${isLast ? '' : I.arrowRight(18)}
            </button>
          `}
        </div>
      </div>
    `;

    hydrateImages(overlay);

    // Clear one-shot animation flags after applying
    state.lastPageDirection = '';
    if (isFreshSubmit) state.lastSubmittedOption = null;

    // Gentle scroll to feedback when newly submitted
    if (q.id === lastRenderedQuizQId && att.isSubmitted && isFreshSubmit) {
      setTimeout(() => {
        const sc = document.getElementById('quiz-scroll');
        if (sc) sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' });
      }, 120);
    }
    lastRenderedQuizQId = q.id;

    // Events
    overlay.querySelector('[data-close-quiz]').addEventListener('click', () => Store.closeSession());
    overlay.querySelector('[data-open-settings]').addEventListener('click', () => openModal('settings'));
    overlay.querySelector('[data-toggle-recite]').addEventListener('click', () => {
      vibrate(8);
      Store.toggleSessionReciteMode();
    });
    overlay.querySelector('[data-open-jump]').addEventListener('click', () => openModal('jump'));
    overlay.querySelector('[data-toggle-fav]').addEventListener('click', () => {
      vibrate(8);
      Store.toggleFavorite(q.id);
    });
    overlay.querySelector('[data-too-easy]').addEventListener('click', () => {
      if (isFlyingEasy) return;
      isFlyingEasy = true;
      vibrate(18);
      const page = document.getElementById('quiz-page');
      if (page) page.classList.add('flying-out');
      setTimeout(() => {
        isFlyingEasy = false;
        Store.markCurrentAsTooEasy();
      }, 280);
    });
    overlay.querySelectorAll('[data-opt]').forEach(el => {
      el.addEventListener('click', () => {
        vibrate(8);
        Store.onOptionClicked(q.id, Number(el.dataset.opt));
      });
    });
    overlay.querySelector('[data-submit-multi]')?.addEventListener('click', () => Store.submitMultipleChoice(q.id));
    overlay.querySelector('[data-prev-q]')?.addEventListener('click', () => Store.jumpToQuestion(s.currentIndex - 1));
    overlay.querySelector('[data-next-q]')?.addEventListener('click', () => Store.nextQuestionOrFinish());
    overlay.querySelector('[data-remove-wrong-inline]')?.addEventListener('click', () => Store.removeWrongQuestion(q.id));
    overlay.querySelector('[data-too-easy-inline]')?.addEventListener('click', () => {
      overlay.querySelector('[data-too-easy]')?.click();
    });
    overlay.querySelectorAll('[data-request-ai]').forEach(el => {
      el.addEventListener('click', () => {
        if (AI.isConfigured(state.progress.aiConfig)) {
          Store.requestAiExplanation(q.id);
        } else {
          openModal('ai');
        }
      });
    });
    overlay.querySelectorAll('.quiz-img').forEach(img => {
      img.addEventListener('click', () => openImageViewer(img.src));
    });

    // Touch swipe left / right navigation
    const scrollEl = document.getElementById('quiz-scroll');
    let touchStartX = 0;
    let touchStartY = 0;
    scrollEl.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }, { passive: true });
    scrollEl.addEventListener('touchend', (e) => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        if (dx < 0 && s.currentIndex < s.questions.length - 1) {
          Store.jumpToQuestion(s.currentIndex + 1);
        } else if (dx > 0 && s.currentIndex > 0) {
          Store.jumpToQuestion(s.currentIndex - 1);
        }
      }
    }, { passive: true });
  }

  function renderFeedbackCard(q, att, isRecitePreview, isInWrong, isAiLoading, aiError, aiOk, streak) {
    const cls = isRecitePreview ? 'recite' : att.isCorrect ? 'correct' : 'wrong';
    const title = isRecitePreview
      ? `背题模式 · 正确答案：${letters(q.answers)}`
      : att.isCorrect
        ? (streak >= 3 ? `太强了！${streak}连击！` : '回答正确！')
        : `回答错误 · 正确答案：${letters(q.answers)}`;

    return `
      <div class="feedback-card ${cls}">
        <div class="row-between gap-8">
          <div class="row gap-8 flex-1" style="font-size:15px;font-weight:800;">
            ${isRecitePreview ? I.menuBook(20) : att.isCorrect ? I.checkCircle(20) : I.cancelCircle(20)}
            <span>${title}</span>
          </div>
          ${(att.isCorrect || isRecitePreview) && isInWrong ? `
            <button class="tag green" style="border:1px solid var(--green);background:rgba(255,255,255,0.88);cursor:pointer;padding:4px 8px;" data-remove-wrong-inline="1" type="button">移出错题</button>
          ` : att.isCorrect ? `
            <button class="text-btn purple" style="font-size:12px;padding:3px 6px;" data-too-easy-inline="1" type="button">太简单？斩掉</button>
          ` : ''}
        </div>
        ${!isRecitePreview && !att.isCorrect ? `
          <div style="font-size:12px;font-weight:600;opacity:0.88;margin-top:4px;">已自动收录到「错题本」</div>
        ` : ''}
        ${q.explanation ? `
          <div class="feedback-exp-box">
            <div>解析：${esc(q.explanation)}</div>
            <div style="display:flex;justify-content:flex-end;margin-top:6px;">
              ${isAiLoading ? `
                <span style="display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:var(--blue-dark);">
                  <span class="spinner"></span> AI 解析中...
                </span>
              ` : `
                <button class="text-btn" style="font-size:11px;color:var(--blue-dark);padding:2px 6px;" data-request-ai="1" type="button">
                  ${I.sparkle(13)} AI 深度解析
                </button>
              `}
            </div>
          </div>
        ` : `
          <button class="ai-cta-box" data-request-ai="1" ${isAiLoading ? 'disabled' : ''} type="button">
            ${isAiLoading
              ? `<span class="spinner"></span> AI 正在生成解析...`
              : `${I.sparkle(16)} ${aiOk ? '暂无解析 · 点击用 AI 自动生成' : '暂无解析 · 点击配置 AI API 自动解析'}`
            }
          </button>
        `}
        ${aiError ? `
          <div class="row-between gap-8" style="margin-top:6px;">
            <span style="font-size:11px;color:var(--red-dark);font-weight:600;">${esc(aiError)}</span>
            <button class="text-btn" style="font-size:11px;color:var(--blue-dark);padding:2px 6px;" data-request-ai="1" type="button">重试</button>
          </div>
        ` : ''}
        ${q.explanationImages?.length ? `
          <div class="quiz-img-list">
            ${q.explanationImages.map(ref => `<img class="quiz-img" data-img-ref="${esc(ref)}" alt="解析图片" />`).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }

  // ==================== Banners ====================
  function renderBanners(state) {
    const banner = document.getElementById('status-banner');
    if (state.statusBanner) {
      banner.textContent = state.statusBanner;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }

    const undo = document.getElementById('undo-toast');
    if (state.lastEasySkippedQuestion && state.activeSession) {
      undo.classList.remove('hidden');
      undo.innerHTML = `
        <span>已斩除简单题，后续刷题自动跳过</span>
        <button class="undo-btn" id="btn-undo-easy" type="button">${I.undo(14)} 撤销</button>
      `;
      document.getElementById('btn-undo-easy').addEventListener('click', () => Store.undoLastEasySkip());
    } else {
      undo.classList.add('hidden');
    }
  }

  // ==================== Full-screen Image Viewer ====================
  function openImageViewer(src) {
    if (!src) return;
    const viewer = document.getElementById('image-viewer');
    viewer.classList.remove('hidden');
    viewer.setAttribute('aria-hidden', 'false');
    viewer.innerHTML = `
      <button class="viewer-close" id="viewer-close" type="button" aria-label="关闭">${I.close(22)}</button>
      <img src="${esc(src)}" alt="放大预览" />
    `;
    viewer.addEventListener('click', closeImageViewer, { once: true });
    document.getElementById('viewer-close').addEventListener('click', closeImageViewer);
  }

  function closeImageViewer() {
    const viewer = document.getElementById('image-viewer');
    viewer.classList.add('hidden');
    viewer.setAttribute('aria-hidden', 'true');
  }

  // ==================== Modals & Bottom Sheets ====================
  function openModal(type, data = null) {
    modalState = { type, data };
    renderModal();
  }

  function closeModal() {
    modalState = null;
    const root = document.getElementById('modal-root');
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  function renderModal() {
    const root = document.getElementById('modal-root');
    if (!modalState) {
      root.classList.add('hidden');
      return;
    }
    root.classList.remove('hidden');
    const isSheet = modalState.type === 'settings' || modalState.type === 'jump';
    root.classList.toggle('sheet-mode', isSheet);
    const state = Store.state;

    let body = '';
    if (modalState.type === 'paste') {
      body = `
        <div class="modal-dialog">
          <h3 class="modal-title">粘贴 JSON / CSV 导入</h3>
          <div>
            <label class="field-label">题库名称（可选）</label>
            <input class="field-input" id="paste-name" placeholder="例如：病理学重点" />
          </div>
          <div>
            <label class="field-label">粘贴 JSON 或 CSV 内容</label>
            <textarea class="field-textarea" id="paste-content" rows="7" placeholder="粘贴题目内容..."></textarea>
          </div>
          <div class="modal-actions">
            <button class="text-btn muted" data-modal-close="1" type="button">取消</button>
            <button class="text-btn green" id="paste-confirm" type="button">立即导入</button>
          </div>
        </div>
      `;
    } else if (modalState.type === 'template') {
      body = `
        <div class="modal-dialog">
          <h3 class="modal-title">题库导入标准模板</h3>
          <div class="row gap-6" id="tpl-tabs">
            <button class="mode-chip flex-1" data-tpl="0" type="button" style="background:var(--purple-dark);color:#fff;border-color:var(--purple-dark);">ZIP 图文</button>
            <button class="mode-chip flex-1" data-tpl="1" type="button">JSON</button>
            <button class="mode-chip flex-1" data-tpl="2" type="button">CSV</button>
          </div>
          <pre class="code-preview" id="tpl-code">${esc(window.ImportParser.ZIP_TEMPLATE_GUIDE)}</pre>
          <div class="modal-actions">
            <button class="text-btn muted" data-modal-close="1" type="button">关闭</button>
            <button class="text-btn green" id="tpl-copy" type="button">${I.copy(15)} 复制模板</button>
          </div>
        </div>
      `;
    } else if (modalState.type === 'ai') {
      const cfg = state.progress.aiConfig;
      body = `
        <div class="modal-dialog">
          <h3 class="modal-title"><span style="color:var(--blue);display:flex;">${I.sparkle(20)}</span> AI 自动解析 API 配置</h3>
          <div style="font-size:12px;color:var(--text-secondary);">兼容所有 OpenAI 格式接口，点下方预设可快速填入：</div>
          <div class="h-scroll" id="ai-presets">
            ${AI.PRESETS.map((p, i) => `
              <button class="filter-chip" data-preset="${i}" style="${cfg.baseUrl.trim().toLowerCase() === p.baseUrl.toLowerCase() ? 'background:var(--blue);color:#fff;border-color:var(--blue-dark);' : ''}" type="button">${esc(p.label)}</button>
            `).join('')}
          </div>
          <div>
            <label class="field-label">API 地址 (Base URL)</label>
            <input class="field-input" id="ai-url" value="${esc(cfg.baseUrl)}" placeholder="https://api.deepseek.com" />
          </div>
          <div>
            <label class="field-label">API Key</label>
            <div class="row gap-6">
              <input class="field-input flex-1" id="ai-key" type="password" value="${esc(cfg.apiKey)}" placeholder="sk-..." />
              <button class="icon-btn" id="ai-toggle-key" type="button" aria-label="显示或隐藏">${I.eye(18)}</button>
            </div>
          </div>
          <div>
            <label class="field-label">模型名称 (Model)</label>
            <input class="field-input" id="ai-model" value="${esc(cfg.model)}" placeholder="deepseek-chat" />
          </div>
          <div class="setting-row" id="ai-auto-row">
            <div class="flex-1">
              <div class="setting-title" style="font-size:13px;">无解析时自动生成</div>
              <div class="setting-sub" style="font-size:11px;">交卷后若题目没解析，自动请求 AI 并永久保存到本地</div>
            </div>
            <button class="duo-switch ${cfg.autoGenerateWhenEmpty ? 'on' : ''}" id="ai-auto-switch" type="button"></button>
          </div>
          <div class="row gap-8">
            <button class="duo-outline-btn sm blue" id="ai-test-btn" style="min-width:92px;" type="button">测试连接</button>
            <span id="ai-test-msg" style="font-size:12px;font-weight:700;flex:1;"></span>
          </div>
          <div style="font-size:11px;color:var(--text-muted);">注：API Key 仅保存在你的设备本地，不会上传到任何第三方服务器。</div>
          <div class="modal-actions">
            <button class="text-btn muted" data-modal-close="1" type="button">取消</button>
            <button class="text-btn green" id="ai-save-btn" type="button">保存配置</button>
          </div>
        </div>
      `;
    } else if (modalState.type === 'support') {
      body = `
        <div class="modal-dialog" style="text-align:center;">
          <h3 class="modal-title" style="justify-content:center;"><span style="color:var(--red);display:flex;">${I.heart(20)}</span> 支持作者 XD</h3>
          <img class="qr-img" src="./assets/support_author_qr.jpg" alt="微信收款码" />
          <div style="font-size:12px;color:var(--text-secondary);line-height:1.5;">
            感谢支持！iPhone 可长按图片保存到相册，或点下方下载保存，再用微信扫一扫识别。
          </div>
          <div class="modal-actions" style="justify-content:center;">
            <button class="text-btn muted" data-modal-close="1" type="button">关闭</button>
            <a class="text-btn green" href="./assets/support_author_qr.jpg" download="QuizSpark_Support_XD.jpg" style="text-decoration:none;">
              ${I.download(16)} 保存收款码
            </a>
          </div>
        </div>
      `;
    } else if (modalState.type === 'delete') {
      const target = modalState.data;
      body = `
        <div class="modal-dialog">
          <h3 class="modal-title">删除题库</h3>
          <div style="font-size:14px;color:var(--text-secondary);line-height:1.5;">
            确定要删除「${esc(target.name)}」吗？该题库下的练习记录也会一并清除。
          </div>
          <div class="modal-actions">
            <button class="text-btn muted" data-modal-close="1" type="button">取消</button>
            <button class="text-btn red" id="confirm-del-bank" type="button">确认删除</button>
          </div>
        </div>
      `;
    } else if (modalState.type === 'settings') {
      const aiCfg = state.progress.aiConfig;
      const aiOk = AI.isConfigured(aiCfg);
      body = `
        <div class="modal-sheet">
          <div class="sheet-handle"></div>
          <h3 class="modal-title" style="margin-bottom:14px;">刷题设置</h3>
          <div class="setting-row" id="sheet-autonext">
            <div class="flex-1">
              <div class="setting-title">答对自动跳转下一题</div>
              <div class="setting-sub">选对后短暂展示反馈并自动滑入下一题；答错仍停留查看解析</div>
            </div>
            <button class="duo-switch ${state.progress.autoNextOnCorrect ? 'on' : ''}" type="button"></button>
          </div>
          <div class="divider"></div>
          <div class="setting-row" id="sheet-sound">
            <div class="flex-1">
              <div class="setting-title">刷题音效</div>
              <div class="setting-sub">答对叮咚、连击升调、答错提示与通关音效</div>
            </div>
            <button class="duo-switch ${state.progress.soundEnabled ? 'on' : ''}" type="button"></button>
          </div>
          <div class="divider"></div>
          <div class="setting-row" id="sheet-ai">
            <div class="flex-1">
              <div class="setting-title">AI 自动解析 API</div>
              <div class="setting-sub" style="color:${aiOk ? 'var(--green-dark)' : 'var(--text-secondary)'};">
                ${aiOk ? `已配置 · ${esc(aiCfg.model)}` : '接入 DeepSeek / 通义千问 / OpenAI 等自定义 API'}
              </div>
            </div>
            <span class="tag blue" style="padding:5px 10px;font-size:12px;">配置</span>
          </div>
        </div>
      `;
    } else if (modalState.type === 'jump' && state.activeSession) {
      const s = state.activeSession;
      const done = Object.values(s.attempts).filter(a => a.isSubmitted || a.isEasySkipped).length;
      body = `
        <div class="modal-sheet">
          <div class="sheet-handle"></div>
          <div class="row-between gap-8">
            <div class="flex-1">
              <div style="font-size:19px;font-weight:800;">快速跳转题目</div>
              <div style="font-size:12px;color:var(--text-secondary);">${esc(s.title)} · 已完成 ${done}/${s.questions.length}</div>
            </div>
            <div class="row gap-6">
              ${done > 0 ? `<button class="duo-outline-btn sm orange" id="sheet-reset" type="button">重做</button>` : ''}
              <button class="duo-outline-btn sm green" id="sheet-finish" type="button">结束结算</button>
            </div>
          </div>
          <div class="legend-row">
            <span class="legend-dot"><i style="background:var(--green);"></i>答对</span>
            <span class="legend-dot"><i style="background:var(--red);"></i>答错</span>
            <span class="legend-dot"><i style="background:var(--purple);"></i>已斩</span>
            <span class="legend-dot"><i style="background:var(--blue);"></i>当前</span>
            <span class="legend-dot"><i style="background:var(--border-strong);"></i>未做</span>
          </div>
          <div class="jump-grid">
            ${s.questions.map((q, idx) => {
              const att = Store.attemptFor(s, q.id);
              const cls = ['jump-cell'];
              if (att.isEasySkipped) cls.push('easy');
              else if (att.isSubmitted && att.isCorrect) cls.push('correct');
              else if (att.isSubmitted && !att.isCorrect) cls.push('wrong');
              if (idx === s.currentIndex) cls.push('current');
              return `<button class="${cls.join(' ')}" data-jump-idx="${idx}" type="button">${idx + 1}</button>`;
            }).join('')}
          </div>
        </div>
      `;
    }

    root.innerHTML = `<div class="modal-backdrop" data-modal-close="1"></div>${body}`;
    root.querySelectorAll('[data-modal-close]').forEach(el => el.addEventListener('click', closeModal));

    // Bind specific modal actions
    if (modalState.type === 'paste') {
      document.getElementById('paste-confirm').addEventListener('click', () => {
        const name = document.getElementById('paste-name').value.trim();
        const content = document.getElementById('paste-content').value;
        if (Store.importFromText(content, name || '粘贴导入题库')) closeModal();
      });
    } else if (modalState.type === 'template') {
      let cur = 0;
      const texts = [
        window.ImportParser.ZIP_TEMPLATE_GUIDE,
        window.ImportParser.JSON_TEMPLATE,
        window.ImportParser.CSV_TEMPLATE
      ];
      const colors = ['var(--purple-dark)', 'var(--blue)', 'var(--green)'];
      const msgs = ['已复制 ZIP 图文打包说明到剪贴板', '已复制 JSON 模板到剪贴板', '已复制 CSV 模板到剪贴板'];
      root.querySelectorAll('[data-tpl]').forEach(btn => {
        btn.addEventListener('click', () => {
          cur = Number(btn.dataset.tpl);
          document.getElementById('tpl-code').textContent = texts[cur];
          root.querySelectorAll('[data-tpl]').forEach((b, i) => {
            b.style.background = i === cur ? colors[i] : 'var(--bg)';
            b.style.color = i === cur ? '#fff' : 'var(--text-secondary)';
            b.style.borderColor = i === cur ? colors[i] : 'var(--border-strong)';
          });
        });
      });
      document.getElementById('tpl-copy').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(texts[cur]);
          Store.showBanner(msgs[cur]);
        } catch {
          Store.showBanner('复制失败，请长按模板文字手动复制');
        }
      });
    } else if (modalState.type === 'ai') {
      let autoGen = !!state.progress.aiConfig.autoGenerateWhenEmpty;
      let testing = false;
      const urlEl = document.getElementById('ai-url');
      const keyEl = document.getElementById('ai-key');
      const modelEl = document.getElementById('ai-model');
      const swEl = document.getElementById('ai-auto-switch');
      const msgEl = document.getElementById('ai-test-msg');

      root.querySelectorAll('[data-preset]').forEach(btn => {
        btn.addEventListener('click', () => {
          const p = AI.PRESETS[Number(btn.dataset.preset)];
          urlEl.value = p.baseUrl;
          modelEl.value = p.model;
          msgEl.textContent = '';
          root.querySelectorAll('[data-preset]').forEach((b, i) => {
            const active = i === Number(btn.dataset.preset);
            b.style.background = active ? 'var(--blue)' : 'var(--surface)';
            b.style.color = active ? '#fff' : 'var(--text-primary)';
            b.style.borderColor = active ? 'var(--blue-dark)' : 'var(--border-strong)';
          });
        });
      });
      document.getElementById('ai-toggle-key').addEventListener('click', (e) => {
        const show = keyEl.type === 'password';
        keyEl.type = show ? 'text' : 'password';
        e.currentTarget.innerHTML = show ? I.eyeOff(18) : I.eye(18);
      });
      document.getElementById('ai-auto-row').addEventListener('click', () => {
        autoGen = !autoGen;
        swEl.classList.toggle('on', autoGen);
      });
      document.getElementById('ai-test-btn').addEventListener('click', async (e) => {
        if (testing) return;
        testing = true;
        e.currentTarget.innerHTML = '<span class="spinner"></span>';
        msgEl.textContent = '';
        const res = await AI.testConnection({
          baseUrl: urlEl.value.trim(),
          apiKey: keyEl.value.trim(),
          model: modelEl.value.trim(),
          autoGenerateWhenEmpty: autoGen
        });
        testing = false;
        e.currentTarget.textContent = '测试连接';
        msgEl.textContent = res.ok ? '连接成功！' : res.message;
        msgEl.style.color = res.ok ? 'var(--green-dark)' : 'var(--red)';
      });
      document.getElementById('ai-save-btn').addEventListener('click', () => {
        Store.updateAiConfig({
          baseUrl: urlEl.value.trim(),
          apiKey: keyEl.value.trim(),
          model: modelEl.value.trim(),
          autoGenerateWhenEmpty: autoGen
        });
        closeModal();
      });
    } else if (modalState.type === 'delete') {
      document.getElementById('confirm-del-bank').addEventListener('click', () => {
        Store.deleteBank(modalState.data.id);
        closeModal();
      });
    } else if (modalState.type === 'settings') {
      document.getElementById('sheet-autonext').addEventListener('click', (e) => {
        Store.toggleAutoNext();
        e.currentTarget.querySelector('.duo-switch').classList.toggle('on', Store.state.progress.autoNextOnCorrect);
      });
      document.getElementById('sheet-sound').addEventListener('click', (e) => {
        Store.toggleSound();
        e.currentTarget.querySelector('.duo-switch').classList.toggle('on', Store.state.progress.soundEnabled);
      });
      document.getElementById('sheet-ai').addEventListener('click', () => openModal('ai'));
    } else if (modalState.type === 'jump') {
      root.querySelectorAll('[data-jump-idx]').forEach(btn => {
        btn.addEventListener('click', () => {
          closeModal();
          Store.jumpToQuestion(Number(btn.dataset.jumpIdx));
        });
      });
      document.getElementById('sheet-reset')?.addEventListener('click', () => {
        closeModal();
        Store.resetCurrentSessionAttempts();
      });
      document.getElementById('sheet-finish')?.addEventListener('click', () => {
        closeModal();
        Store.finishSessionNow();
      });
    }
  }

  // ==================== Root Render ====================
  function render(state) {
    if (!state.initialized) return;

    const container = document.getElementById('tab-content');
    if (state.currentTab !== lastRenderedTab) {
      container.classList.remove('tab-fade-in');
      void container.offsetWidth;
      container.classList.add('tab-fade-in');
      container.scrollTop = 0;
      lastRenderedTab = state.currentTab;
    }

    if (state.currentTab === 0) renderHome(container, state);
    else if (state.currentTab === 1) renderMistakes(container, state);
    else if (state.currentTab === 2) renderFavorites(container, state);
    else renderManage(container, state);

    renderBottomNav(state);
    renderQuiz(state);
    renderBanners(state);
  }

  // Global file picker binding
  document.getElementById('file-input').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) Store.importFile(file);
  });

  // Register Service Worker for offline PWA support
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  Store.subscribe(render);
  Store.init();
})();
