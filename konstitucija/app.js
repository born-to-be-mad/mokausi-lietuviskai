// Тренажёр Конституции: колоды «термины / глаголы / прилагательные / факты»; карточки (интервальное повторение
// по Лейтнеру), тест, прогресс. Данные — window.KONST из data/decks.js (генерирует scripts/web.py).
// Прогресс — localStorage этого браузера.
(() => {
  'use strict';
  const D = window.KONST;
  const app = document.getElementById('app');
  const STORE = 'konst.terms.v1', PREFS = 'konst.prefs.v1';   // имена ключей прежние: прогресс терминов сохраняется
  const MIN = 60e3, DAY = 864e5;
  const INTERVAL = [0, 10 * MIN, DAY, 3 * DAY, 7 * DAY, 14 * DAY];   // по номеру коробки 0…5
  const LEARNED = 3;            // коробка ≥ 3 — «выучено»
  const NEW_PER_SESSION = 15;   // новых карточек за сессию
  const QUIZ_LEN = 10;

  // ---------- хранение (localStorage может быть недоступен — тогда всё живёт до перезагрузки) ----------
  const read = (k, dflt) => { try { return JSON.parse(localStorage.getItem(k)) || dflt; } catch { return dflt; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } };
  let progress = read(STORE, {});
  const prefs = Object.assign({ deck: 'terms', sk: 'all', dir: 'lt-ru', mode: 'cards' }, read(PREFS, {}));
  // прямые ссылки (QR-коды в книге): ?d=facts|terms|verbs|adjs, ?sk=N (глава), ?m=cards|quiz|progress
  const qp = new URLSearchParams(location.search);
  if (D.decks[qp.get('d')]) { prefs.deck = qp.get('d'); prefs.sk = 'all'; }
  if (/^\d+$/.test(qp.get('sk') || '')) prefs.sk = qp.get('sk');
  if (['cards', 'quiz', 'tasks', 'progress'].includes(qp.get('m'))) prefs.mode = qp.get('m');
  if (!D.decks[prefs.deck]) prefs.deck = 'terms';
  const savePrefs = () => write(PREFS, prefs);

  const rec = t => progress[t.key] || { box: 0, due: 0, right: 0, wrong: 0 };
  // досрочно — с прошлого шага прошло меньше половины перерыва (5 минут из 10, полдня из дня…): верный ответ отмечается,
  // но шага к «выучено» не даёт и срок не сдвигает — иначе два прохода подряд «выучивают» слово за минуту
  const early = r => r.box > 0 && Date.now() < r.due - INTERVAL[r.box] / 2;
  function grade(t, ok) {
    const r = Object.assign({}, rec(t)), soon = ok && early(r);
    if (ok) { if (!soon) r.box = Math.min(5, r.box + 1); r.right++; } else { r.box = 1; r.wrong++; }
    if (!soon) r.due = Date.now() + INTERVAL[r.box];
    r.t = Date.now();                                  // когда менялась — для синхронизации между устройствами (sync.js)
    progress[t.key] = r;
    write(STORE, progress);
    window.Look?.track('c');                           // «сегодня сделано» (look.js)
    return soon;
  }

  // ---------- помощники ----------
  const deck = () => D.decks[prefs.deck];
  const items = () => deck().items;
  const chapter = no => D.chapters.find(c => c.no === no);
  const pool = () => prefs.sk === 'all' ? items() : items().filter(t => t.sk === +prefs.sk);
  const plain = s => (s || '').replace(/\|/g, '');
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const isDue = t => { const r = rec(t); return r.box > 0 && r.due <= Date.now(); };
  const dupRu = () => new Set(items().map(t => t.ru).filter((ru, i, a) => a.indexOf(ru) !== i));
  // слова RU-перевода (≥ 4 букв): «гарантировать, обеспечивать» и «обеспечивать» — пересекаются
  const ruWords = s => new Set((s.toLowerCase().match(/[а-яё]{4,}/g) || []));
  const overlaps = (a, b) => { const w = ruWords(b); for (const x of ruWords(a)) if (w.has(x)) return true; return false; };

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
      else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c);
    return n;
  }
  // «valstyb|ė» → valstyb<span class=end>ė</span> (окончание — цветом, как в книге)
  function forms(s) {
    const out = [], re = /([^\s|]+)\|([^\s|,.;:!?]+)/g;
    let last = 0, m;
    while ((m = re.exec(s))) {
      out.push(s.slice(last, m.index), m[1], el('span', { class: 'end' }, m[2]));
      last = re.lastIndex;
    }
    out.push(s.slice(last));
    return out;
  }
  // произношение (speak.js): что читать вслух — у глаголов формы с паузами, у фактов весь факт
  const S = window.Speak;
  const sayText = t => prefs.deck === 'verbs' ? t.lt.split(' ').join(', ') : t.lt;
  let speakNow = null;              // что прочитать по клавише S на текущем экране
  const sayBtn = text => (S && S.available() ? S.button(text) : null);
  // формы слова в карточке: у глаголов три формы через « · »
  const ltForms = t => forms(prefs.deck === 'verbs' ? t.lt.split(' ').join(' · ') : t.lt);
  // ссылка на статью — в тексте Конституции (tekstas.html), в новой вкладке, чтобы не сбить тренировку
  const cite = t => t.art ? el('a', { class: 'artlink', href: t.art === '0' ? 'tekstas.html#sk0' : `tekstas.html#str${t.art}`, target: '_blank', rel: 'noopener', title: 'Atidaryti straipsnį (открыть статью в новой вкладке)' },
    t.art === '0' ? '(Preambulė)' : `(${t.artsk} SK. ${t.art} str.)`) : '';
  const chTag = t => { const c = chapter(t.sk); return c ? `${c.roman}. ${c.lt}` : ''; };

  // слово новое (ни разу не отвечали), учу (отвечали, но ещё не выучено) или выучено (коробка ≥ LEARNED: узнано 3 раза
  // подряд — сразу, через 10 минут и через день); due — пора повторить сейчас, next — когда ближайшее следующее повторение
  function stats(list) {
    const now = Date.now();
    let learned = 0, learning = 0, due = 0, fresh = 0, next = Infinity;
    for (const t of list) {
      const r = rec(t);
      if (r.box === 0) { fresh++; continue; }
      if (r.box >= LEARNED) learned++; else learning++;
      if (r.due <= now) due++; else next = Math.min(next, r.due);
    }
    return { total: list.length, learned, learning, due, fresh, next: next === Infinity ? 0 : next };
  }
  const bar = (part, total) => el('div', { class: 'bar' }, el('span', { style: `width:${total ? Math.round(100 * part / total) : 0}%` }));
  // полоска набора: выучено (зелёное) и учу (светлее), остальное — новые
  const pct = (n, total) => `${total ? (100 * n / total).toFixed(1) : 0}%`;
  const segBar = s => el('div', { class: 'bar seg', role: 'img',
    'aria-label': `Išmokta ${s.learned}, mokomasi ${s.learning}, nauji ${s.fresh} iš ${s.total} (выучено, учу, новые)` },
    el('span', { class: 'known', style: `width:${pct(s.learned, s.total)}` }), el('span', { class: 'learn', style: `width:${pct(s.learning, s.total)}` }));
  // «через 8 мин», «сегодня в 18:40», «завтра», «через 3 дня» — когда следующее повторение
  function whenNext(ts) {
    const d = ts - Date.now(), at = new Date(ts), day = x => new Date(x).toDateString();
    const hm = at.toLocaleTimeString('lt-LT', { hour: '2-digit', minute: '2-digit' });
    if (d < 60 * MIN) { const m = Math.max(1, Math.ceil(d / MIN)); return [`po ${m} min.`, `через ${m} мин`]; }
    if (day(ts) === day(Date.now())) return [`šiandien ${hm}`, `сегодня в ${hm}`];
    if (day(ts) === day(Date.now() + DAY)) return [`rytoj ${hm}`, `завтра в ${hm}`];
    const n = Math.round((new Date(at.toDateString()) - new Date(new Date().toDateString())) / DAY);
    return [`po ${n} d.`, `через ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'день' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'дня' : 'дней'}`];
  }

  function meter() {
    const s = stats(pool()), w = s.next ? whenNext(s.next) : null;
    document.getElementById('meter').replaceChildren(...[      // replaceChildren(null) напишет «null» — пустое убираем
      el('span', { class: 'mline' }, `Išmokta (выучено): ${s.learned} · mokomasi (учу): ${s.learning} · nauji (новые): ${s.fresh} — iš ${s.total}`),
      s.due ? el('span', { class: 'mline due' }, `Kartoti dabar (повторить сейчас): ${s.due}`)
        : w ? el('span', { class: 'mline' }, `Kitas kartojimas: ${w[0]} `, el('span', { class: 'ru' }, `(следующее повторение ${w[1]})`)) : null,
      segBar(s)].filter(Boolean));
  }

  // ---------- карточки ----------
  let queue = [], session = { right: 0, wrong: 0 }, keyHandler = null;

  function startCards() {
    const list = pool();
    const due = list.filter(isDue).sort((a, b) => rec(a).due - rec(b).due);
    const fresh = list.filter(t => rec(t).box === 0).slice(0, NEW_PER_SESSION);
    run([...due, ...fresh]);
  }
  const run = list => { queue = list; session = { right: 0, wrong: 0, early: 0, total: queue.length }; nextCard(); };
  const EXTRA = 10;                                    // «Neišmokti» и «Atsitiktiniai» — по 10 карточек вне расписания
  // невыученные: сначала «учу» (меньше шагов — раньше), потом новые
  const unlearned = () => {
    const learning = shuffle(pool().filter(t => rec(t).box > 0 && rec(t).box < LEARNED)).sort((a, b) => rec(a).box - rec(b).box);
    return [...learning, ...shuffle(pool().filter(t => rec(t).box === 0))].slice(0, EXTRA);
  };

  function backDetails(t) {
    if (prefs.deck === 'facts') return t.art ? el('div', { class: 'ex' }, el('span', { class: 'art' }, cite(t))) : null;
    const label = deck().forms;
    return [
      label || t.gram ? el('div', { class: 'gram' }, [label, t.gram].filter(Boolean).join(' · ')) : null,
      t.syn && t.syn.length ? el('div', { class: 'syn' }, `≈ ${t.syn.join(', ')} `, el('span', { class: 'ru' }, '(синонимы)')) : null,
      t.ex ? el('div', { class: 'ex' }, el('div', {}, forms(t.ex), sayBtn(t.ex), ' ', el('span', { class: 'art' }, cite(t))),
        el('div', { class: 'exru' }, t.exru)) : null,
    ];
  }

  function nextCard() {
    meter();
    if (!queue.length) return cardsDone();
    const t = queue[0], ltFirst = prefs.dir === 'lt-ru';
    const fc = isFacts() ? 'front fact' : 'front';   // факт — целое предложение: шрифт поменьше
    const front = ltFirst
      ? el('div', { class: fc }, ltForms(t), sayBtn(sayText(t)))
      : el('div', { class: fc + ' ru-side' }, t.ru);
    const hint = !ltFirst && dupRu().has(t.ru) && t.exru ? el('div', { class: 'hint' }, `Pvz. (напр.): ${t.exru}`) : null;
    const back = el('div', { class: 'back', hidden: true },
      ltFirst ? el('div', { class: 'main ru-side' }, t.ru) : el('div', { class: 'main' }, ltForms(t), sayBtn(sayText(t))),
      backDetails(t));
    const answer = ok => {
      if (grade(t, ok)) session.early++;
      queue.shift(); if (ok) session.right++; else { session.wrong++; queue.push(t); } nextCard();
    };
    // «Žinojau / Nežinojau» — сразу (перевод понятен — можно ответить, не открывая); «Rodyti» в карточке только открывает перевод
    const show = el('button', { class: 'reveal', type: 'button', on: { click: reveal } },
      ltFirst ? 'Rodyti vertimą ' : 'Rodyti lietuviškai ', el('span', { class: 'ru' }, ltFirst ? '(показать перевод)' : '(показать по-литовски)'),
      ' ', el('span', { class: 'key' }, '␣'));
    const no = el('button', { class: 'no', on: { click: () => answer(false) } }, 'Nežinojau (не знал) ', el('span', { class: 'key' }, '1'));
    const yes = el('button', { class: 'yes', on: { click: () => answer(true) } }, 'Žinojau (знал) ', el('span', { class: 'key' }, '2'));
    function reveal() {
      if (!back.hidden) return;
      back.hidden = false; show.hidden = true; yes.focus(); speakNow = () => S.say(sayText(t));
      window.Look?.say(back.textContent);                        // экранному диктору — обратная сторона карточки
    }
    speakNow = ltFirst ? () => S.say(sayText(t)) : null;     // RU → LT: литовское — только после «Rodyti»
    keyHandler = e => {
      if (e.key === ' ' || e.key === 'Enter') {                  // на другой кнопке (Žinojau…) Enter нажимает её саму
        if (!show.hidden && (e.target === show || e.target.tagName !== 'BUTTON')) { e.preventDefault(); reveal(); } }
      else if (e.key === '1') answer(false);                     // ответить можно и не открывая перевод
      else if (e.key === '2') answer(true);
    };
    app.replaceChildren(
      el('div', { class: 'card' },
        el('div', { class: 'tag' }, `${deck().lt} · ${chTag(t)} · liko (осталось): ${queue.length}`),
        front, hint, show, back),
      el('div', { class: 'actions' }, no, yes));
    show.focus();
  }

  function cardsDone() {
    keyHandler = null;
    const s = stats(pool()), left = s.fresh, w = s.next ? whenNext(s.next) : null;
    app.replaceChildren(el('div', { class: 'card empty' },
      session.total
        ? el('p', { class: 'summary' }, `Atlikta! (готово) Žinojau (знал): ${session.right}, nežinojau (не знал): ${session.wrong}.`)
        : el('p', { class: 'summary' }, 'Šiandien kartoti nieko nereikia. (Сегодня повторять нечего.)'),
      s.learning ? el('p', {}, `Mokomasi: ${s.learning}. `, el('span', { class: 'ru' }, `Слова, которые вы узнали один раз, теперь «учу». `
        + 'Выученными они станут, когда вы узнаете их ещё два раза: через 10 минут и на следующий день — карточки сами вернутся'
        + (w && !s.due ? ` (ближайшее повторение ${w[1]}).` : '.'))) : null,
      session.early ? el('p', {}, `Anksčiau laiko: ${session.early}. `, el('span', { class: 'ru' }, `Раньше срока: ${session.early}. `
        + 'Верный ответ отмечен, но шаг к «выучено» засчитывается, когда пройдёт хотя бы половина перерыва: 5 минут из 10, полдня из дня.')) : null,
      s.due ? el('p', {}, `Jau galima kartoti (уже пора повторить): ${s.due}.`) : null,
      left ? el('p', {}, `Dar nauji žodžiai (ещё новые слова): ${left}.`) : null,
      el('div', { class: 'actions wrap' },
        left || s.due ? el('button', { class: 'primary', on: { click: startCards } }, 'Toliau (дальше)') : null,
        s.learning ? el('button', { class: 'unlearned', on: { click: () => run(unlearned()) } },
          `Neišmokti ${Math.min(EXTRA, s.learning + s.fresh)} (невыученные)`) : null,
        el('button', { on: { click: () => run(shuffle(pool()).slice(0, EXTRA)) } }, `Atsitiktiniai ${EXTRA} (случайные)`))));
  }

  // ---------- тест ----------
  let quiz = null, answered = false;
  function startQuiz() {
    const list = pool();
    // сначала то, что пора повторить, затем новое, затем выученное — внутри групп случайно
    const prio = t => isDue(t) ? 0 : rec(t).box === 0 ? 1 : 2;
    const chosen = shuffle(list).sort((a, b) => prio(a) - prio(b)).slice(0, QUIZ_LEN);
    quiz = { items: chosen, i: 0, score: 0, mistakes: [] };
    nextQuestion();
  }

  // факты: вопрос «число» (в факте спрятано число) или «смысл» (какой перевод верный); слова: перевод / лемма
  const isFacts = () => prefs.deck === 'facts';
  function options(t) {
    const ltFirst = prefs.dir === 'lt-ru';
    if (isFacts() && t.num) return shuffle(t.num.options).map(o => ({ t: o === t.num.answer ? t : null, label: o }));
    if (isFacts()) {            // неверные — другие факты той же главы (их надо прочитать); перевод отличается
      const val = x => ltFirst ? x.ru : x.lt;
      // факты с числом в неверные варианты не берём — иначе перевод подскажет ответ на «Koks skaičius?»
      const pool2 = items().filter(x => x.key !== t.key && !x.num);
      const cand = [...shuffle(pool2.filter(x => x.sk === t.sk)), ...shuffle(pool2.filter(x => x.sk !== t.sk))]
        .filter((x, i, a) => a.findIndex(y => val(y) === val(x)) === i);
      return shuffle([t, ...cand.slice(0, 3)]).map(x => ({ t: x, label: val(x) }));
    }
    const val = x => ltFirst ? x.ru : x.lemma;
    const near = pool().length >= 4 ? pool() : items();             // варианты — из той же главы, если хватает
    // неверный вариант не должен оказаться верным: не синоним, без общих слов в переводе
    const wrongOk = x => x.key !== t.key && x.ru !== t.ru && !overlaps(x.ru, t.ru)
      && !(t.syn || []).includes(x.lemma) && !(x.syn || []).includes(t.lemma);
    const cand = [...shuffle(near), ...shuffle(items())]
      .filter((x, i, a) => wrongOk(x) && a.findIndex(y => val(y) === val(x)) === i);
    return shuffle([t, ...cand.slice(0, 3)]).map(x => ({ t: x, label: val(x) }));
  }

  function nextQuestion() {
    meter();
    if (quiz.i >= quiz.items.length) return quizDone();
    const t = quiz.items[quiz.i], ltFirst = prefs.dir === 'lt-ru';
    const opts = options(t);
    answered = false;
    const next = el('button', { class: 'btn primary', hidden: true, on: { click: () => { quiz.i++; nextQuestion(); } } }, 'Kitas (дальше)');
    const buttons = opts.map((o, k) => el('button', { on: { click: () => pick(k) } }, `${k + 1}. ${o.label}`));
    // после ответа на вопрос по факту — весь факт на обоих языках
    const feedback = isFacts() ? el('div', { class: 'feedback', hidden: true },
      el('div', {}, forms(t.lt), sayBtn(t.lt), ' ', el('span', { class: 'art' }, cite(t))), el('div', { class: 'exru' }, t.ru)) : null;
    function pick(k) {
      if (!next.hidden) return;
      const ok = opts[k].t === t;
      buttons.forEach((b, j) => { b.disabled = true; if (opts[j].t === t) b.classList.add('ok'); });
      if (!ok) { buttons[k].classList.add('wrong'); quiz.mistakes.push(t); } else quiz.score++;
      grade(t, ok);
      answered = true;
      if (feedback) feedback.hidden = false;
      next.hidden = false; next.focus();
      window.Look?.say(ok ? 'Teisingai (верно).' : `Neteisingai (неверно). Teisingai: ${opts.find(o => o.t === t).label}.`);
    }
    keyHandler = e => {
      const n = +e.key;
      if (n >= 1 && n <= opts.length) pick(n - 1);
      else if ((e.key === 'Enter' || e.key === ' ') && !next.hidden) { e.preventDefault(); next.click(); }
    };
    let prompt;
    speakNow = null;
    if (isFacts() && t.num) {
      const [a, b] = t.num.text.split('___');
      speakNow = () => S.say(t.num.text);
      prompt = [el('div', { class: 'ask' }, 'Koks skaičius? (какое число?)'),
        el('div', { class: 'front fact' }, a, el('span', { class: 'blank' }, '___'), b, sayBtn(t.num.text))];
    } else if (isFacts()) {
      if (ltFirst) speakNow = () => S.say(t.lt);
      prompt = [el('div', { class: 'ask' }, ltFirst ? 'Ką tai reiškia? (что это значит?)' : 'Kaip tai lietuviškai? (как это по-литовски?)'),
        ltFirst ? el('div', { class: 'front fact' }, t.lt, sayBtn(t.lt)) : el('div', { class: 'front fact ru-side' }, t.ru)];
    } else {
      if (ltFirst) speakNow = () => S.say(t.lemma);
      prompt = [ltFirst ? el('div', { class: 'front' }, t.lemma, sayBtn(t.lemma)) : el('div', { class: 'front ru-side' }, t.ru),
        !ltFirst && dupRu().has(t.ru) && t.exru ? el('div', { class: 'hint' }, `Pvz. (напр.): ${t.exru}`) : null];
    }
    const card = el('div', { class: 'card', tabindex: '-1' },
      el('div', { class: 'tag' }, `${quiz.i + 1} / ${quiz.items.length} · ${deck().lt} · ${chTag(t)}`),
      prompt, el('div', { class: 'opts' + (isFacts() && !t.num ? ' long' : '') }, buttons), feedback);
    app.replaceChildren(card, next);
    if (quiz.i > 0) card.focus({ preventScroll: true });      // после «Kitas» — к новому вопросу (диктор его прочтёт)
  }

  function quizDone() {
    keyHandler = null;
    const q = quiz;
    app.replaceChildren(el('div', { class: 'card' },
      el('p', { class: 'summary' }, `Rezultatas (результат): ${q.score} / ${q.items.length}`),
      bar(q.score, q.items.length),
      q.mistakes.length ? el('div', {},
        el('p', {}, 'Klaidos (ошибки) — jos grįš į korteles (вернутся в карточки):'),
        el('ul', { class: 'mistakes' }, q.mistakes.map(t => el('li', {}, ltForms(t), ' — ', t.ru)))) : null),
      el('div', { class: 'actions' }, el('button', { class: 'primary', on: { click: startQuiz } }, 'Dar kartą (ещё раз)')));
  }

  // ---------- задания (как тесты 7.4, 7.7, 7.8 книги) ----------
  const CAT_NAME = { terms: ['daiktavardis', 'daiktavardžiai', 'сущ.'], verbs: ['veiksmažodis', 'veiksmažodžiai', 'глаг.'],
                     adjs: ['būdvardis', 'būdvardžiai', 'прил.'] };
  const CAT_DECK = { term: 'terms', verb: 'verbs', adj: 'adjs', other: 'kiti' };
  const inChapter = list => { if (prefs.sk === 'all') return list; const f = list.filter(t => t.sk === +prefs.sk); return f.length >= 4 ? f : list; };
  const simple = w => /^[a-ząčęėįšųūž]+$/.test(w);          // одно слово со строчной — без подсказки формой
  const TASKS = {
    syn: { lt: 'Sinonimai', ru: 'синонимы', about: 'Глагол → какой глагол значит то же самое?', make() {
      const verbs = D.decks.verbs.items, by = Object.fromEntries(verbs.map(v => [v.lemma, v]));
      const aspect = (a, b) => a.endsWith(b) || b.endsWith(a);   // skelbti → paskelbti — вид, а не синоним
      const pairs = [];
      for (const a of inChapter(verbs)) for (const s of a.syn || []) if (by[s] && !aspect(a.lemma, s)) pairs.push([a, by[s]]);
      return shuffle(pairs).slice(0, QUIZ_LEN).map(([a, b]) => {
        const wrong = shuffle(verbs.filter(x => x !== a && x !== b && !(a.syn || []).includes(x.lemma)
          && !overlaps(x.ru, a.ru) && !overlaps(x.ru, b.ru))).slice(0, 3);
        const opts = shuffle([b, ...wrong]);
        return { ask: 'Kuris žodis reiškia tą patį? (какое слово значит то же?)', prompt: a.lemma, say: a.lemma,
          qru: a.ru, opts: opts.map(x => x.lemma), optsru: opts.map(x => x.ru), correct: opts.indexOf(b), grade: a,
          explain: [el('b', {}, `${a.lemma} ≈ ${b.lemma}`), ` — ${a.ru}`] };
      });
    } },
    odd: { lt: 'Kuris žodis netinka?', ru: 'лишнее слово', about: 'Три слова одной части речи и одно другой — найдите лишнее.', make() {
      const cats = Object.keys(CAT_NAME), out = [];
      const words = c => inChapter(D.decks[c].items).filter(t => simple(t.lemma));
      for (let i = 0; i < QUIZ_LEN; i++) {
        const [m, o] = shuffle(cats);
        const three = shuffle(words(m)).slice(0, 3), odd = shuffle(words(o))[0];
        if (three.length < 3 || !odd) continue;
        const opts = shuffle([...three, odd]);
        out.push({ ask: 'Kuris žodis netinka? (какое слово лишнее?)', prompt: '', opts: opts.map(x => x.lemma),
          optsru: opts.map(x => x.ru), correct: opts.indexOf(odd),
          explain: [el('b', {}, odd.lemma), ` — ${CAT_NAME[o][0]} (${CAT_NAME[o][2]}); kiti — ${CAT_NAME[m][1]} (${CAT_NAME[m][2]})`] });
      }
      return out;
    } },
    cloze: { lt: 'Įrašykite žodį', ru: 'пропущенное слово', about: 'В ключевом факте пропущено слово — выберите его (в начальной форме).', make() {
      const shape = w => `${/^[A-ZĄČĘĖĮŠŲŪŽ]/.test(w)}:${w.split(' ').length}`;
      // факт берём, только если найдутся ≥ 3 неверных варианта того же вида, что ответ
      const fair = f => D.decks[CAT_DECK[f.cloze.cat]].items.filter(x => x.lemma !== f.cloze.lemma && shape(x.lemma) === shape(f.cloze.lemma)).length >= 3;
      const facts = inChapter(D.decks.facts.items).filter(f => f.cloze && CAT_DECK[f.cloze.cat] && fair(f));
      return shuffle(facts).slice(0, QUIZ_LEN).map(f => {
        const c = f.cloze, deckItems = D.decks[CAT_DECK[c.cat]].items, ans = deckItems.find(x => x.lemma === c.lemma);
        const low = f.lt.toLowerCase();
        // неверные: та же часть речи, другой смысл, нет в самом факте; сначала — из других глав (меньше шанс подойти)
        const ok = x => x.lemma !== c.lemma && !low.includes(x.lemma.slice(0, -1).toLowerCase()) && (!ans || !overlaps(x.ru, ans.ru));
        // и того же вида, что ответ (заглавная буква, число слов) — иначе «Ministras Pirmininkas» среди строчных выдаёт себя
        const want = shape(c.lemma);
        const rank = x => (shape(x.lemma) === want ? 0 : 2) + (x.sk !== f.sk ? 0 : 1);
        const cand = shuffle(deckItems.filter(ok)).sort((a, b) => rank(a) - rank(b));
        const opts = shuffle([c.lemma, ...cand.slice(0, 3).map(x => x.lemma)]);
        const [pre, post] = c.text.split('___');
        const ruOf = l => (deckItems.find(x => x.lemma === l) || {}).ru || '';
        return { ask: 'Kuris žodis tinka? (какое слово подходит?)', prompt: [pre, el('span', { class: 'blank' }, '___'), post],
          qru: f.ru, opts, optsru: opts.map(ruOf), correct: opts.indexOf(c.lemma), grade: f, sayAfter: f.lt,
          explain: [el('div', {}, pre, el('b', {}, c.answer), post, ' ', el('span', { class: 'art' }, cite(f))),
            el('div', { class: 'exru' }, f.ru), c.answer.toLowerCase() !== c.lemma.toLowerCase() ? el('div', { class: 'ru' }, `forma (форма): ${c.lemma} → ${c.answer}`) : null] };
      });
    } },
    gal: { lt: 'Galūnės', ru: 'окончания', about: 'Пример из Конституции без окончания — выберите нужную форму существительного или прилагательного (падеж, число, род).', make() {
      // варианты — другие формы того же слова (scripts/web.py: ending_drill), подходящая по смыслу — только одна
      const list = inChapter([...D.decks.terms.items, ...D.decks.adjs.items].filter(t => t.gal));
      return shuffle(list).slice(0, QUIZ_LEN).map(t => {
        const g = t.gal, word = g.stem + g.end;
        const opts = shuffle([word, ...shuffle(g.alt).slice(0, 3).map(e => g.stem + e)]);
        return { ask: 'Kuri forma tinka? (какая форма подходит?)',
          prompt: [g.pre, g.stem, el('span', { class: 'blank short' }, '___'), g.post, el('div', { class: 'exru' }, t.exru)],
          opts, correct: opts.indexOf(word), grade: t, sayAfter: t.ex,
          explain: [el('div', {}, g.pre, g.stem, el('span', { class: 'end' }, g.end), g.post, ' ', el('span', { class: 'art' }, cite(t))),
            el('div', { class: 'ru' }, word.toLowerCase() === t.lemma.toLowerCase() ? t.lemma : `${t.lemma} → ${word.toLowerCase()}`, g.lab ? ` · ${g.lab}` : '')] };
      });
    } },
  };

  let task = null;
  function showTasks() {
    keyHandler = null; speakNow = null; meter();
    const c = prefs.sk === 'all' ? null : chapter(+prefs.sk);
    app.replaceChildren(
      el('div', { class: 'card' },
        el('h2', { class: 'cardh' }, 'Užduotys', el('span', { class: 'ru' }, 'задания как в книге')),
        el('p', { class: 'ru' }, 'Как тесты в книге: по 10 вопросов, проверка сразу. ' + (c ? `Глава: ${c.roman}. ${c.lt}.` : 'Все главы (главу можно выбрать выше).'))),
      ...Object.entries(TASKS).map(([k, t]) => el('div', { class: 'card task' },
        el('div', { class: 'front fact' }, t.lt, ' ', el('span', { class: 'ru' }, `(${t.ru})`)),
        el('p', { class: 'ru' }, t.about),
        el('div', { class: 'actions' }, el('button', { class: 'primary', on: { click: () => startTask(k) } }, 'Pradėti (начать)')))));
  }
  function startTask(kind) {
    const items = TASKS[kind].make();
    if (!items.length) { app.replaceChildren(el('div', { class: 'card empty' }, 'Šiai temai užduočių nėra (для этой главы заданий нет).')); return; }
    task = { kind, items, i: 0, score: 0, mistakes: [], peek: {} };
    taskQuestion();
  }
  function taskQuestion() {
    if (task.i >= task.items.length) return taskDone();
    const q = task.items[task.i];
    let done = false;
    const next = el('button', { class: 'btn primary', hidden: true, on: { click: () => { task.i++; taskQuestion(); } } }, 'Kitas (дальше)');
    // перевод «подсмотреть»: кнопка RU у вопроса и вариантов (если перевод есть); подсказки считаются; после ответа — у всех
    const ruOpt = k => q.optsru && q.optsru[k] ? el('span', { class: 'optru', hidden: !task.peek[`${task.i}:${k}`] }, q.optsru[k]) : null;
    const optRu = q.opts.map((_, k) => ruOpt(k));
    const peekBtn = (key, target) => target ? el('button', { class: 'peek', type: 'button', title: 'Rodyti vertimą (показать перевод — считается подсказкой)',
      'aria-label': 'Rodyti vertimą (показать перевод)', on: { click: e => {
        e.stopPropagation(); if (done) return;
        task.peek[`${task.i}:${key}`] = true; target.hidden = false; e.currentTarget.classList.add('on');
      } } }, 'RU') : null;
    const qRu = q.qru ? el('div', { class: 'qru', hidden: !task.peek[`${task.i}:q`] }, q.qru) : null;
    const buttons = q.opts.map((o, k) => el('button', { on: { click: () => pick(k) } }, `${k + 1}. ${o}`, optRu[k]));
    const peeks = [peekBtn('q', qRu), ...q.opts.map((_, k) => peekBtn(k, optRu[k]))];
    const feedback = el('div', { class: 'feedback', hidden: true }, q.explain, q.sayAfter ? sayBtn(q.sayAfter) : null);
    function pick(k) {
      if (done) return;
      done = true;
      const ok = k === q.correct;
      buttons.forEach((b, j) => { b.disabled = true; if (j === q.correct) b.classList.add('ok'); });
      [qRu, ...optRu].forEach(r => { if (r) r.hidden = false; });      // после ответа перевод — у всех строк
      peeks.forEach(b => b && b.remove());
      if (!ok) { buttons[k].classList.add('wrong'); task.mistakes.push(q); } else task.score++;
      if (q.grade) grade(q.grade, ok);
      feedback.hidden = false; next.hidden = false; next.focus();
      window.Look?.say((ok ? 'Teisingai (верно). ' : 'Neteisingai (неверно). ') + feedback.textContent);
      speakNow = q.sayAfter ? () => S.say(q.sayAfter) : speakNow;
    }
    speakNow = q.say ? () => S.say(q.say) : null;
    keyHandler = e => {
      const n = +e.key;
      if (n >= 1 && n <= q.opts.length) pick(n - 1);
      else if ((e.key === 't' || e.key === 'T') && !done && peeks[0]) peeks[0].click();   // T — перевод вопроса
      else if ((e.key === 'Enter' || e.key === ' ') && done) { e.preventDefault(); next.click(); }
    };
    const card = el('div', { class: 'card', tabindex: '-1' },
        el('div', { class: 'tag' }, `${task.i + 1} / ${task.items.length} · ${TASKS[task.kind].lt}`),
        el('div', { class: 'ask' }, q.ask),
        q.prompt ? el('div', { class: 'front fact' }, q.prompt, q.say ? sayBtn(q.say) : null, peeks[0]) : null,
        qRu,
        el('div', { class: 'opts' }, buttons.map((b, k) => peeks[k + 1] ? el('div', { class: 'optrow' }, b, peeks[k + 1]) : b)), feedback);
    app.replaceChildren(card, next);
    if (task.i > 0) card.focus({ preventScroll: true });
  }
  function taskDone() {
    keyHandler = null; speakNow = null;
    app.replaceChildren(el('div', { class: 'card' },
      el('p', { class: 'summary' }, `${TASKS[task.kind].lt}: ${task.score} / ${task.items.length}`),
      bar(task.score, task.items.length),
      Object.keys(task.peek).length ? el('p', { class: 'ru' }, `Vertimo užuominos (подсказки перевода): ${Object.keys(task.peek).length}`) : null),
      el('div', { class: 'actions' },
        el('button', { class: 'primary', on: { click: () => startTask(task.kind) } }, 'Dar kartą (ещё раз)'),
        el('button', { on: { click: showTasks } }, 'Kitos užduotys (другие задания)')));
  }

  // ---------- прогресс ----------
  function showProgress() {
    keyHandler = null;
    meter();
    const rows = D.chapters.map(c => {
      const list = items().filter(t => t.sk === c.no);
      if (!list.length) return null;
      const s = stats(list);
      return el('tr', {},
        el('td', {}, el('div', {}, `${c.roman}. ${c.lt}`), el('div', { class: 'ru' }, c.ru), segBar(s)),
        el('td', { class: 'num' }, `${s.learned}/${s.total}`, s.due ? el('div', {}, `↻ ${s.due}`) : null),
        el('td', {}, el('button', { on: { click: () => { prefs.sk = String(c.no); setMode('cards'); } } }, 'Mokytis')));
    });
    const decksRow = Object.entries(D.decks).map(([k, d]) => {
      const s = stats(d.items), started = s.learned + s.learning;
      return el('div', { class: 'deckstat confirm-host' },
        el('div', { class: 'dsrow' },
          el('div', {}, `${d.lt} `, el('span', { class: 'ru' }, `(${d.ru})`),
            ` — ${s.learned} / ${s.total}`, s.learning ? el('span', { class: 'ru' }, ` · учу ${s.learning}`) : null),
          started ? el('button', { class: 'dsreset', 'data-reset': k, 'aria-label': `${d.lt}: pradėti iš naujo (сбросить прогресс набора «${d.ru}»)`,
            on: { click: e => resetDeck(e.currentTarget, k) } }, 'Iš naujo ', el('span', { class: 'ru' }, '(сбросить)')) : null),
        segBar(s));
    });
    app.replaceChildren(
      el('div', { class: 'card' },
        el('h2', { class: 'cardh' }, 'Visi rinkiniai', el('span', { class: 'ru' }, 'все наборы: выучено из всех слов')),
        decksRow,
        el('p', { class: 'ru' }, `«Выучено» — слово узнано правильно ${LEARNED} раза подряд с перерывами (10 минут, потом день); `
          + '«учу» — уже отвечали, но ещё не выучено (зелёным — выучено, светлее — учу). ↻ — пора повторить. '
          + 'Раньше срока шаг засчитывается, если прошла хотя бы половина перерыва. «Iš naujo» — сбросить один набор.')),
      el('div', { class: 'card' },
        el('h2', { class: 'cardh' }, `${deck().lt} — pagal skirsnius`, el('span', { class: 'ru' }, `${deck().ru} по главам`)),
        el('table', { class: 'stats' }, el('tbody', {}, rows))),
      ...(window.Look ? [window.Look.backupBox()] : []),           // сохранить / загрузить прогресс файлом
      el('div', { class: 'actions' }, el('button', {
        on: { click: e => window.Look.ask(e.currentTarget, 'Ištrinti visą pažangą?', 'Удалить весь прогресс во всех наборах?',
          { yes: 'Ištrinti', yesRu: 'удалить', danger: true }).then(ok => {
          if (ok) { progress = { _reset: Date.now() }; write(STORE, progress); showProgress(); window.Look.toast('Pažanga ištrinta.', 'Прогресс тренажёра удалён.'); }
        }) }
      }, 'Visi rinkiniai iš naujo (сбросить все наборы)')));
  }
  // сброс одного набора: его слова снова новые. Не удаляем записи, а пишем «пустые» с новым t — так сброс доходит
  // и до других устройств (sync.js: по слову побеждает более свежая запись); «Grąžinti» возвращает прежние
  function resetDeck(btn, k) {
    const d = D.decks[k], had = d.items.filter(t => progress[t.key]), n = had.filter(t => rec(t).box > 0).length;
    window.Look.ask(btn, `Ištrinti rinkinio „${d.lt}“ pažangą?`, `Удалить прогресс набора «${d.ru}» (${n} сл.)? Другие наборы не изменятся.`,
      { yes: 'Ištrinti', yesRu: 'удалить', danger: true }).then(ok => {
      if (!ok) return;
      const before = Object.fromEntries(had.map(t => [t.key, progress[t.key]])), now = Date.now();
      for (const t of had) progress[t.key] = { box: 0, due: 0, right: 0, wrong: 0, t: now };
      write(STORE, progress);
      const redraw = () => { if (prefs.mode === 'progress') showProgress(); else meter(); };
      redraw();
      window.Look.toast(`„${d.lt}“ — iš naujo.`, `Прогресс набора «${d.ru}» удалён.`, { undo: () => {
        const t = Date.now();
        for (const [key, r] of Object.entries(before)) progress[key] = Object.assign({}, r, { t });   // свежее t — чтобы вернулось и при синхронизации
        write(STORE, progress); redraw();
      } });
    });
  }

  // ---------- каркас ----------
  const deckSel = document.getElementById('deck'), skSel = document.getElementById('sk'), dirSel = document.getElementById('dir');

  function fillChapters() {     // главы, в которых в текущей колоде есть слова
    skSel.replaceChildren(el('option', { value: 'all' }, `Visi skirsniai (все главы) — ${items().length}`),
      ...D.chapters.map(c => {
        const n = items().filter(t => t.sk === c.no).length;
        return n ? el('option', { value: String(c.no) }, `${c.roman}. ${c.lt} — ${n}`) : null;
      }).filter(Boolean));
    if (![...skSel.options].some(o => o.value === prefs.sk)) prefs.sk = 'all';
    skSel.value = prefs.sk;
  }

  // настройки одной строкой: «Terminai · Visi skyriai · LT → RU» — остальное по нажатию (на телефоне карточка на первом экране)
  function setSummary() {
    const c = D.chapters.find(x => String(x.no) === prefs.sk);
    document.getElementById('setnow').textContent = `${deck().lt} · ${c ? `${c.roman} skyrius` : 'Visi skyriai'} · ${prefs.dir === 'ru-lt' ? 'RU → LT' : 'LT → RU'}`;
  }
  function setMode(mode) {
    prefs.mode = mode; savePrefs(); setSummary();
    skSel.value = prefs.sk;
    document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    ({ cards: startCards, quiz: startQuiz, tasks: showTasks, progress: showProgress })[mode]();
  }

  if (matchMedia('(min-width: 900px)').matches) document.getElementById('nustatymai').open = true;   // компьютер — сразу открыты
  deckSel.append(...Object.entries(D.decks).map(([k, d]) => el('option', { value: k }, `${d.lt} — ${d.items.length}`)));
  deckSel.value = prefs.deck; dirSel.value = prefs.dir;
  fillChapters();
  deckSel.addEventListener('change', () => { prefs.deck = deckSel.value; fillChapters(); setMode(prefs.mode); });
  skSel.addEventListener('change', () => { prefs.sk = skSel.value; setMode(prefs.mode === 'progress' ? 'cards' : prefs.mode); });
  dirSel.addEventListener('change', () => { prefs.dir = dirSel.value; setMode(prefs.mode); });
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  document.addEventListener('keydown', e => {
    if ((e.key === 's' || e.key === 'S' || e.key === 'š' || e.key === 'Š') && speakNow && !e.ctrlKey && !e.metaKey && !e.altKey
        && !/^(SELECT|INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { speakNow(); return; }
    if (keyHandler && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(SELECT|INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) keyHandler(e);
  });
  // голос: есть литовский — показать выбор скорости и перерисовать экран с кнопками; нет — подсказка
  if (S) S.onReady(ok => {
    document.getElementById(ok ? 'voiceCtl' : 'novoice').hidden = false;
    if (!ok) return;
    const rate = document.getElementById('rate');
    rate.value = String(S.rate === 0.7 ? 0.7 : 0.9);
    rate.addEventListener('change', () => { S.rate = Number(rate.value); });
    const pick = S.voiceSelect();                                   // голос: Ona / Leonas (если записаны оба)
    if (pick) { const c = document.getElementById('voicePickCtl'); c.append(pick); c.hidden = false; }
    // перерисовать текущий экран с кнопками, не сбрасывая сессию (вопрос — только если ещё без ответа)
    if (prefs.mode === 'cards' && queue.length) nextCard();
    else if (prefs.mode === 'quiz' && quiz && !answered && quiz.i < quiz.items.length) nextQuestion();
  });
  setMode(prefs.mode);
})();
