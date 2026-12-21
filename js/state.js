// 1:1 port of QuizViewModel.kt state store and business logic
window.QuizStore = (() => {
  const listeners = new Set();

  const state = {
    initialized: false,
    currentTab: 0, // 0=刷题, 1=错题本, 2=收藏, 3=题库管理
    banks: [],
    selectedBankId: null,
    progress: window.QuizStorage.defaultProgress(),
    orderMode: 'SEQUENTIAL', // SEQUENTIAL | RANDOM
    reciteMode: false,
    activeSession: null,
    lastEasySkippedQuestion: null,
    aiLoadingIds: new Set(),
    aiErrors: {},
    statusBanner: null,
    mistakesSelectedBankId: null,
    mistakesExpanded: {},
    favoritesSelectedBankId: null,
    favoritesExpanded: {},
    expandEasyList: false,
    lastPageDirection: '', // '', 'left', 'right'
    lastSubmittedOption: null // { questionId, index, isCorrect }
  };

  let bannerTimer = null;
  let undoTimer = null;
  let autoNextTimer = null;

  function emit() {
    for (const fn of listeners) fn(state);
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function persistBanks() {
    window.QuizStorage.saveBanks(state.banks).catch(() => {});
  }

  function persistProgress() {
    window.QuizStorage.saveProgress(state.progress).catch(() => {});
  }

  function showBanner(msg) {
    state.statusBanner = msg;
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      state.statusBanner = null;
      emit();
    }, 3200);
    emit();
  }

  function clearBanner() {
    state.statusBanner = null;
    if (bannerTimer) clearTimeout(bannerTimer);
    emit();
  }

  function getSelectedBank() {
    return state.banks.find(b => b.id === state.selectedBankId) || state.banks[0] || null;
  }

  function getAllQuestions() {
    return state.banks.flatMap(b => b.questions);
  }

  function getWrongQuestions() {
    const wrongSet = new Set(state.progress.wrongIds);
    const easySet = new Set(state.progress.easySkippedIds);
    return getAllQuestions().filter(q => wrongSet.has(q.id) && !easySet.has(q.id));
  }

  function getFavoriteQuestions() {
    const favSet = new Set(state.progress.favoriteIds);
    return getAllQuestions().filter(q => favSet.has(q.id));
  }

  function getEasySkippedQuestions() {
    const easySet = new Set(state.progress.easySkippedIds);
    return getAllQuestions().filter(q => easySet.has(q.id));
  }

  function getBankChapters(bank) {
    const seen = new Set();
    const out = [];
    for (const q of bank.questions) {
      if (!seen.has(q.chapter)) {
        seen.add(q.chapter);
        out.push(q.chapter);
      }
    }
    return out;
  }

  function getChapterSummariesForSelectedBank() {
    const bank = getSelectedBank();
    if (!bank) return [];
    const easySet = new Set(state.progress.easySkippedIds);
    const masteredSet = new Set(state.progress.masteredIds);
    const wrongSet = new Set(state.progress.wrongIds);
    return getBankChapters(bank).map(ch => {
      const qs = bank.questions.filter(q => q.chapter === ch);
      const active = qs.filter(q => !easySet.has(q.id));
      return {
        name: ch,
        totalCount: qs.length,
        activeCount: active.length,
        masteredCount: active.filter(q => masteredSet.has(q.id)).length,
        wrongCount: active.filter(q => wrongSet.has(q.id)).length,
        easyCount: qs.length - active.length
      };
    });
  }

  function attemptFor(session, qId) {
    return session.attempts[qId] || {
      selectedOptions: [],
      isSubmitted: false,
      isCorrect: false,
      isEasySkipped: false
    };
  }

  function saveScopePosition(session, index) {
    if (!session.scopeKey) return;
    const q = session.questions[index];
    if (!q) return;
    state.progress.lastQuestionIdByScope = {
      ...state.progress.lastQuestionIdByScope,
      [session.scopeKey]: q.id
    };
    state.progress.lastIndexByScope = {
      ...state.progress.lastIndexByScope,
      [session.scopeKey]: index
    };
  }

  function clearScopePosition(session) {
    if (!session.scopeKey) return;
    const idMap = { ...state.progress.lastQuestionIdByScope };
    const idxMap = { ...state.progress.lastIndexByScope };
    delete idMap[session.scopeKey];
    delete idxMap[session.scopeKey];
    state.progress.lastQuestionIdByScope = idMap;
    state.progress.lastIndexByScope = idxMap;
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  async function init() {
    const [banks, progress] = await Promise.all([
      window.QuizStorage.loadBanks(),
      window.QuizStorage.loadProgress()
    ]);
    state.banks = banks;
    state.selectedBankId = banks[0]?.id || null;
    state.progress = progress;
    window.QuizSoundPlayer.setEnabled(progress.soundEnabled);
    state.initialized = true;
    emit();
  }

  function setTab(tab) {
    state.currentTab = tab;
    emit();
  }

  function selectBank(bankId) {
    state.selectedBankId = bankId;
    emit();
  }

  function setOrderMode(mode) {
    state.orderMode = mode;
    emit();
  }

  function setReciteMode(enabled) {
    state.reciteMode = !!enabled;
    emit();
  }

  function toggleSessionReciteMode() {
    if (!state.activeSession) return;
    const next = !state.activeSession.isReciteMode;
    state.reciteMode = next;
    state.activeSession.isReciteMode = next;
    emit();
  }

  function toggleSound() {
    const next = !state.progress.soundEnabled;
    state.progress.soundEnabled = next;
    window.QuizSoundPlayer.setEnabled(next);
    persistProgress();
    if (next) window.QuizSoundPlayer.playFavorite();
    emit();
  }

  function toggleAutoNext() {
    state.progress.autoNextOnCorrect = !state.progress.autoNextOnCorrect;
    persistProgress();
    emit();
  }

  function updateAiConfig(config) {
    state.progress.aiConfig = { ...config };
    persistProgress();
    const ok = window.AiExplanationClient.isConfigured(config);
    showBanner(ok ? `AI 解析配置已保存（${config.model}）` : 'AI 配置已更新');
  }

  async function requestAiExplanation(questionId) {
    const cfg = state.progress.aiConfig;
    if (!window.AiExplanationClient.isConfigured(cfg)) {
      showBanner('请先在设置中配置 AI API Key');
      return;
    }
    if (state.aiLoadingIds.has(questionId)) return;

    const q = state.activeSession?.questions.find(item => item.id === questionId)
      || getAllQuestions().find(item => item.id === questionId);
    if (!q) return;

    const userSelected = state.activeSession
      ? attemptFor(state.activeSession, questionId).selectedOptions
      : [];

    state.aiLoadingIds.add(questionId);
    delete state.aiErrors[questionId];
    emit();

    const res = await window.AiExplanationClient.explainQuestion(cfg, q, userSelected);
    state.aiLoadingIds.delete(questionId);

    if (res.ok) {
      q.explanation = res.text;
      // Save permanently into bank
      state.banks = state.banks.map(bank => {
        if (bank.id !== q.bankId) return bank;
        return {
          ...bank,
          questions: bank.questions.map(item =>
            item.id === questionId ? { ...item, explanation: res.text } : item
          )
        };
      });
      if (state.activeSession) {
        state.activeSession.questions = state.activeSession.questions.map(item =>
          item.id === questionId ? { ...item, explanation: res.text } : item
        );
      }
      persistBanks();
    } else {
      state.aiErrors[questionId] = res.message;
    }
    emit();
  }

  function startBankQuiz(chapterFilter = null) {
    const bank = getSelectedBank();
    if (!bank) return;
    const easySet = new Set(state.progress.easySkippedIds);
    const filtered = bank.questions.filter(q =>
      (chapterFilter === null || q.chapter === chapterFilter) && !easySet.has(q.id)
    );
    if (!filtered.length) {
      showBanner('该范围暂无可刷题目（可能都已斩除为太简单了）');
      return;
    }
    const ordered = state.orderMode === 'RANDOM' ? shuffle(filtered) : filtered;
    const scopeKey = state.orderMode === 'SEQUENTIAL' ? `${bank.id}::${chapterFilter || 'ALL'}` : null;

    let resumeIndex = 0;
    if (scopeKey) {
      const savedId = state.progress.lastQuestionIdByScope[scopeKey];
      const idxById = savedId ? ordered.findIndex(q => q.id === savedId) : -1;
      if (idxById >= 0) {
        resumeIndex = idxById;
      } else {
        const rawIdx = state.progress.lastIndexByScope[scopeKey] || 0;
        resumeIndex = Math.max(0, Math.min(rawIdx, ordered.length - 1));
      }
    }

    const attempts = {};
    let correctCount = 0;
    let wrongCount = 0;
    for (const q of ordered) {
      const saved = state.progress.savedAttempts[q.id];
      if (saved) {
        attempts[q.id] = {
          selectedOptions: Array.isArray(saved.s) ? [...saved.s] : [],
          isSubmitted: true,
          isCorrect: !!saved.c,
          isEasySkipped: false
        };
        if (saved.c) correctCount++;
        else wrongCount++;
      }
    }

    state.lastPageDirection = '';
    state.lastSubmittedOption = null;
    state.lastEasySkippedQuestion = null;
    state.activeSession = {
      scopeKey,
      title: chapterFilter || '全部章节',
      bankName: bank.name,
      mode: 'NORMAL',
      orderMode: state.orderMode,
      isReciteMode: state.reciteMode,
      questions: ordered,
      currentIndex: resumeIndex,
      attempts,
      currentStreak: 0,
      maxSessionStreak: 0,
      correctCount,
      wrongCount,
      easySkippedCount: 0,
      isFinished: false
    };
    emit();
  }

  function startMistakesQuizByBank(bankId = null, random = false) {
    const wrongs = getWrongQuestions().filter(q => !bankId || q.bankId === bankId);
    if (!wrongs.length) {
      showBanner('太棒了，当前没有待重练的错题！');
      return;
    }
    const bankName = bankId ? state.banks.find(b => b.id === bankId)?.name : null;
    state.lastPageDirection = '';
    state.lastSubmittedOption = null;
    state.lastEasySkippedQuestion = null;
    state.activeSession = {
      scopeKey: null,
      title: bankName ? `错题 · ${bankName}` : '全部错题重练',
      bankName: bankName || '错题本',
      mode: 'MISTAKES',
      orderMode: random ? 'RANDOM' : 'SEQUENTIAL',
      isReciteMode: state.reciteMode,
      questions: random ? shuffle(wrongs) : wrongs,
      currentIndex: 0,
      attempts: {},
      currentStreak: 0,
      maxSessionStreak: 0,
      correctCount: 0,
      wrongCount: 0,
      easySkippedCount: 0,
      isFinished: false
    };
    emit();
  }

  function startFavoritesQuizByBank(bankId = null, random = false) {
    const favs = getFavoriteQuestions().filter(q => !bankId || q.bankId === bankId);
    if (!favs.length) {
      showBanner('暂无已收藏的题目');
      return;
    }
    const bankName = bankId ? state.banks.find(b => b.id === bankId)?.name : null;
    state.lastPageDirection = '';
    state.lastSubmittedOption = null;
    state.lastEasySkippedQuestion = null;
    state.activeSession = {
      scopeKey: null,
      title: bankName ? `收藏 · ${bankName}` : '全部收藏练习',
      bankName: bankName || '收藏夹',
      mode: 'FAVORITES',
      orderMode: random ? 'RANDOM' : 'SEQUENTIAL',
      isReciteMode: state.reciteMode,
      questions: random ? shuffle(favs) : favs,
      currentIndex: 0,
      attempts: {},
      currentStreak: 0,
      maxSessionStreak: 0,
      correctCount: 0,
      wrongCount: 0,
      easySkippedCount: 0,
      isFinished: false
    };
    emit();
  }

  function closeSession() {
    if (autoNextTimer) { clearTimeout(autoNextTimer); autoNextTimer = null; }
    const s = state.activeSession;
    if (s && !s.isFinished && s.scopeKey) {
      saveScopePosition(s, s.currentIndex);
      persistProgress();
    }
    state.activeSession = null;
    state.lastEasySkippedQuestion = null;
    emit();
  }

  function jumpToQuestion(index) {
    const s = state.activeSession;
    if (!s || !s.questions.length) return;
    if (autoNextTimer) { clearTimeout(autoNextTimer); autoNextTimer = null; }
    const clamped = Math.max(0, Math.min(index, s.questions.length - 1));
    if (clamped === s.currentIndex) return;
    state.lastPageDirection = clamped > s.currentIndex ? 'right' : 'left';
    state.lastSubmittedOption = null;
    s.currentIndex = clamped;
    if (s.scopeKey) {
      saveScopePosition(s, clamped);
      persistProgress();
    }
    emit();
  }

  function submitForQuestion(q, selectedOptions) {
    const s = state.activeSession;
    if (!s || attemptFor(s, q.id).isSubmitted) return;

    const selSorted = [...selectedOptions].sort((a, b) => a - b);
    const ansSorted = [...q.answers].sort((a, b) => a - b);
    const isCorrect = selSorted.length === ansSorted.length && selSorted.every((v, i) => v === ansSorted[i]);

    const newStreak = isCorrect ? s.currentStreak + 1 : 0;
    s.currentStreak = newStreak;
    s.maxSessionStreak = Math.max(s.maxSessionStreak, newStreak);
    if (isCorrect) {
      s.correctCount++;
      window.QuizSoundPlayer.playCorrect(newStreak);
      window.Confetti.burst();
    } else {
      s.wrongCount++;
      window.QuizSoundPlayer.playWrong();
    }

    s.attempts[q.id] = {
      selectedOptions: selSorted,
      isSubmitted: true,
      isCorrect,
      isEasySkipped: false
    };
    state.lastSubmittedOption = { questionId: q.id, isCorrect };

    if (s.mode === 'NORMAL') {
      state.progress.savedAttempts[q.id] = { s: selSorted, c: isCorrect };
    }
    state.progress.totalAnswered = (state.progress.totalAnswered || 0) + 1;

    if (isCorrect) {
      if (!state.progress.masteredIds.includes(q.id)) {
        state.progress.masteredIds = [...state.progress.masteredIds, q.id];
      }
      state.progress.bestStreak = Math.max(state.progress.bestStreak || 0, newStreak);
    } else {
      if (!state.progress.wrongIds.includes(q.id)) {
        state.progress.wrongIds = [...state.progress.wrongIds, q.id];
      }
      state.progress.wrongCounts = {
        ...state.progress.wrongCounts,
        [q.id]: (state.progress.wrongCounts[q.id] || 0) + 1
      };
    }

    saveScopePosition(s, s.currentIndex);
    persistProgress();
    emit();

    // Auto-generate AI explanation when empty and user enabled it
    if ((!q.explanation || !q.explanation.trim()) &&
        window.AiExplanationClient.isConfigured(state.progress.aiConfig) &&
        state.progress.aiConfig.autoGenerateWhenEmpty) {
      requestAiExplanation(q.id);
    }

    // Auto-next on correct
    if (isCorrect && state.progress.autoNextOnCorrect && !s.isFinished) {
      const capturedIdx = s.currentIndex;
      if (autoNextTimer) clearTimeout(autoNextTimer);
      autoNextTimer = setTimeout(() => {
        if (state.activeSession === s && s.currentIndex === capturedIdx && !s.isFinished) {
          nextQuestionOrFinish();
        }
      }, 580);
    }
  }

  function onOptionClicked(questionId, optionIndex) {
    const s = state.activeSession;
    if (!s || s.isFinished) return;
    const q = s.questions.find(item => item.id === questionId);
    if (!q) return;
    const att = attemptFor(s, q.id);
    if (att.isSubmitted || att.isEasySkipped) return;

    if (q.type === 'MULTIPLE') {
      const set = new Set(att.selectedOptions);
      if (set.has(optionIndex)) set.delete(optionIndex);
      else set.add(optionIndex);
      s.attempts[q.id] = {
        ...att,
        selectedOptions: Array.from(set).sort((a, b) => a - b)
      };
      emit();
    } else {
      submitForQuestion(q, [optionIndex]);
    }
  }

  function submitMultipleChoice(questionId) {
    const s = state.activeSession;
    if (!s) return;
    const q = s.questions.find(item => item.id === questionId);
    if (!q) return;
    const att = attemptFor(s, q.id);
    if (att.isSubmitted || !att.selectedOptions.length) return;
    submitForQuestion(q, att.selectedOptions);
  }

  function nextQuestionOrFinish() {
    const s = state.activeSession;
    if (!s) return;
    if (autoNextTimer) { clearTimeout(autoNextTimer); autoNextTimer = null; }
    const nextIdx = s.currentIndex + 1;
    if (nextIdx >= s.questions.length) {
      s.isFinished = true;
      window.QuizSoundPlayer.playComplete();
      window.Confetti.burst();
      clearScopePosition(s);
      persistProgress();
    } else {
      state.lastPageDirection = 'right';
      state.lastSubmittedOption = null;
      s.currentIndex = nextIdx;
      saveScopePosition(s, nextIdx);
      persistProgress();
    }
    emit();
  }

  function finishSessionNow() {
    const s = state.activeSession;
    if (!s) return;
    s.isFinished = true;
    window.QuizSoundPlayer.playComplete();
    window.Confetti.burst();
    emit();
  }

  function resetCurrentSessionAttempts() {
    const s = state.activeSession;
    if (!s) return;
    if (s.mode === 'NORMAL') {
      const newSaved = { ...state.progress.savedAttempts };
      for (const q of s.questions) delete newSaved[q.id];
      state.progress.savedAttempts = newSaved;
      clearScopePosition(s);
      persistProgress();
    }
    s.currentIndex = 0;
    s.attempts = {};
    s.currentStreak = 0;
    s.maxSessionStreak = 0;
    s.correctCount = 0;
    s.wrongCount = 0;
    s.easySkippedCount = 0;
    s.isFinished = false;
    state.lastPageDirection = '';
    state.lastSubmittedOption = null;
    showBanner('已清空本轮作答记录，从第 1 题重新开始');
  }

  function markCurrentAsTooEasy() {
    const s = state.activeSession;
    if (!s || s.isFinished) return;
    const q = s.questions[s.currentIndex];
    if (!q) return;

    window.QuizSoundPlayer.playCutEasy();
    const nextIdx = s.currentIndex + 1;
    const finished = nextIdx >= s.questions.length;
    if (finished) {
      window.QuizSoundPlayer.playComplete();
      window.Confetti.burst();
    }

    if (!state.progress.easySkippedIds.includes(q.id)) {
      state.progress.easySkippedIds = [...state.progress.easySkippedIds, q.id];
    }
    state.progress.wrongIds = state.progress.wrongIds.filter(id => id !== q.id);

    const prevAtt = attemptFor(s, q.id);
    if (!prevAtt.isEasySkipped) s.easySkippedCount++;
    s.attempts[q.id] = { ...prevAtt, isEasySkipped: true };

    if (finished) {
      s.isFinished = true;
      clearScopePosition(s);
    } else {
      state.lastPageDirection = 'right';
      s.currentIndex = nextIdx;
      saveScopePosition(s, nextIdx);
    }
    persistProgress();

    state.lastEasySkippedQuestion = q;
    if (undoTimer) clearTimeout(undoTimer);
    undoTimer = setTimeout(() => {
      state.lastEasySkippedQuestion = null;
      emit();
    }, 3000);
    emit();
  }

  function undoLastEasySkip() {
    const lastQ = state.lastEasySkippedQuestion;
    if (!lastQ) return;
    if (undoTimer) clearTimeout(undoTimer);
    state.progress.easySkippedIds = state.progress.easySkippedIds.filter(id => id !== lastQ.id);
    persistProgress();

    const s = state.activeSession;
    if (s) {
      const idx = s.questions.findIndex(q => q.id === lastQ.id);
      if (idx >= 0) s.currentIndex = idx;
      const oldAtt = attemptFor(s, lastQ.id);
      s.attempts[lastQ.id] = { ...oldAtt, isEasySkipped: false };
      s.easySkippedCount = Math.max(0, s.easySkippedCount - 1);
      s.isFinished = false;
      state.lastPageDirection = 'left';
    }
    state.lastEasySkippedQuestion = null;
    showBanner('已撤销斩题，该题已恢复到题库');
  }

  function toggleFavorite(questionId) {
    const exists = state.progress.favoriteIds.includes(questionId);
    if (exists) {
      state.progress.favoriteIds = state.progress.favoriteIds.filter(id => id !== questionId);
    } else {
      state.progress.favoriteIds = [...state.progress.favoriteIds, questionId];
      window.QuizSoundPlayer.playFavorite();
    }
    persistProgress();
    emit();
  }

  function removeWrongQuestion(questionId) {
    state.progress.wrongIds = state.progress.wrongIds.filter(id => id !== questionId);
    persistProgress();
    emit();
  }

  function restoreEasyQuestion(questionId) {
    state.progress.easySkippedIds = state.progress.easySkippedIds.filter(id => id !== questionId);
    persistProgress();
    showBanner('已恢复该题到正常刷题队列');
  }

  function restoreAllEasyQuestions() {
    state.progress.easySkippedIds = [];
    persistProgress();
    showBanner('已恢复全部已斩简单题');
  }

  function importFromText(rawText, bankName = '自定义题库') {
    const res = window.ImportParser.parseAuto(rawText, bankName);
    if (!res.ok) {
      showBanner(res.message);
      return false;
    }
    state.banks = [res.bank, ...state.banks];
    state.selectedBankId = res.bank.id;
    persistBanks();
    const chapters = getBankChapters(res.bank).length;
    const skipNote = res.skippedRows > 0 ? `（跳过 ${res.skippedRows} 条格式异常）` : '';
    showBanner(`导入成功！「${res.bank.name}」共 ${res.bank.questions.length} 题，识别到 ${chapters} 个章节${skipNote}`);
    return true;
  }

  async function importFile(file) {
    if (!file) return;
    try {
      const lower = (file.name || '').toLowerCase();
      let isZip = lower.endsWith('.zip');
      if (!isZip) {
        const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
        isZip = window.QuizZip.hasZipMagic(head);
      }

      if (isZip) {
        const res = await window.QuizZip.importZipFile(file);
        if (!res.ok) {
          showBanner(res.message);
          return;
        }
        state.banks = [res.bank, ...state.banks];
        state.selectedBankId = res.bank.id;
        persistBanks();
        const chapters = getBankChapters(res.bank).length;
        const skipNote = res.skippedRows > 0 ? `（跳过 ${res.skippedRows} 条）` : '';
        showBanner(`图文包导入成功！「${res.bank.name}」共 ${res.bank.questions.length} 题 · ${chapters} 章 · ${res.imageCount} 张图${skipNote}`);
      } else {
        const text = await file.text();
        const name = (file.name || '导入题库').replace(/\.[^.]+$/, '');
        importFromText(text, name);
      }
    } catch (e) {
      showBanner(`读取文件失败：${e.message || '未知错误'}`);
    }
  }

  function deleteBank(bankId) {
    const target = state.banks.find(b => b.id === bankId);
    if (!target) return;
    const removed = new Set(target.questions.map(q => q.id));
    state.banks = state.banks.filter(b => b.id !== bankId);
    state.selectedBankId = state.banks[0]?.id || null;
    state.progress.masteredIds = state.progress.masteredIds.filter(id => !removed.has(id));
    state.progress.wrongIds = state.progress.wrongIds.filter(id => !removed.has(id));
    state.progress.easySkippedIds = state.progress.easySkippedIds.filter(id => !removed.has(id));
    state.progress.favoriteIds = state.progress.favoriteIds.filter(id => !removed.has(id));
    const newSaved = { ...state.progress.savedAttempts };
    for (const id of removed) delete newSaved[id];
    state.progress.savedAttempts = newSaved;
    persistBanks();
    persistProgress();
    window.QuizStorage.deleteBankImages(bankId);
    showBanner(`已删除题库「${target.name}」`);
  }

  function resetSelectedBankProgress() {
    const bank = getSelectedBank();
    if (!bank) return;
    const ids = new Set(bank.questions.map(q => q.id));
    const prefix = `${bank.id}::`;
    state.progress.masteredIds = state.progress.masteredIds.filter(id => !ids.has(id));
    state.progress.wrongIds = state.progress.wrongIds.filter(id => !ids.has(id));
    const newSaved = { ...state.progress.savedAttempts };
    for (const id of ids) delete newSaved[id];
    state.progress.savedAttempts = newSaved;
    const idMap = {};
    for (const [k, v] of Object.entries(state.progress.lastQuestionIdByScope)) {
      if (!k.startsWith(prefix)) idMap[k] = v;
    }
    const idxMap = {};
    for (const [k, v] of Object.entries(state.progress.lastIndexByScope)) {
      if (!k.startsWith(prefix)) idxMap[k] = v;
    }
    state.progress.lastQuestionIdByScope = idMap;
    state.progress.lastIndexByScope = idxMap;
    persistProgress();
    showBanner(`已重置「${bank.name}」的练习与错题记录（已斩简单题保留）`);
  }

  return {
    state,
    subscribe,
    emit,
    init,
    setTab,
    selectBank,
    setOrderMode,
    setReciteMode,
    toggleSessionReciteMode,
    toggleSound,
    toggleAutoNext,
    updateAiConfig,
    requestAiExplanation,
    getSelectedBank,
    getBankChapters,
    getWrongQuestions,
    getFavoriteQuestions,
    getEasySkippedQuestions,
    getChapterSummariesForSelectedBank,
    attemptFor,
    startBankQuiz,
    startMistakesQuizByBank,
    startFavoritesQuizByBank,
    closeSession,
    jumpToQuestion,
    onOptionClicked,
    submitMultipleChoice,
    nextQuestionOrFinish,
    finishSessionNow,
    resetCurrentSessionAttempts,
    markCurrentAsTooEasy,
    undoLastEasySkip,
    toggleFavorite,
    removeWrongQuestion,
    restoreEasyQuestion,
    restoreAllEasyQuestions,
    importFromText,
    importFile,
    deleteBank,
    resetSelectedBankProgress,
    showBanner,
    clearBanner
  };
})();
