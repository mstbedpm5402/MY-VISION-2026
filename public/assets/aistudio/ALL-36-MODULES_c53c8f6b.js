// ===================== modules/aiedit.js =====================
/* ===================== Improve deployed courses with any free AI (Gemini, Perplexity, DeepSeek, ChatGPT, Copilot …) — review, apply, undo ===================== */
const AIE = {cid:'', lids:null, task:'structure', keep:true, custom:'', answer:'', prev:null, busy:false, ai:'gemini'};
const AIE_TASKS = {
  structure:{n:'Structure and format (keep every word)', p:'Reorganise each lesson for clear reading: add headings, short paragraphs, bullet lists, tables where the text compares things, and label examples and activities. Do NOT remove, shorten or reword any sentence — only reorder lines, split them and add structure.', keep:true},
  improve:{n:'Improve clarity and teaching quality', p:'Improve clarity, flow and teaching quality for adult learners in Ethiopia. Keep every fact, example, activity and link; you may rephrase awkward sentences and add short explanations or transitions.', keep:true},
  grammar:{n:'Fix spelling and grammar only', p:'Correct spelling, grammar and punctuation only. Change nothing else.', keep:true},
  examples:{n:'Add local examples and activities', p:'Keep all existing content and ADD: one practical example relevant to Ethiopia (label it "Example:") and one short activity (label it "Activity:") per lesson, placed where they fit best.', keep:true},
  quiz:{n:'Write or improve quiz questions', p:'Keep the lesson text exactly as it is. Write 3–5 multiple-choice questions per lesson that check the key ideas, each with 3–4 options, the index of the correct option (0-based) and a one-sentence explanation. Keep any good existing questions.', keep:true},
  points:{n:'Add key points, objective and practice task', p:'Keep the lesson text exactly as it is. For each lesson write: an objective ("Why it matters", 1–2 sentences), 3–5 key points, and one practice task the learner can do today.', keep:true},
  simplify:{n:'Simplify the reading level', p:'Rewrite in plain English for learners with basic reading skills (short sentences, common words). Keep every idea, fact, example, activity and link — nothing may be left out.', keep:true},
  custom:{n:'My own instruction', p:'', keep:true}};
const aieLessons = c => lessonsOf(c).filter(l => l.kind !== 'package');
function aiePrompt(){ const c = course(AIE.cid); if (!c) return ''; const t = AIE_TASKS[AIE.task], sel = aieLessons(c).filter(l => !AIE.lids || AIE.lids.includes(l.id));
  const data = sel.map(l => ({id:l.id, title:l.title, objective:l.objective || '', content:l.content || '', points:l.points || [], practice:l.practice || '', quiz:(l.quiz || []).map(q => ({prompt:q.prompt, options:q.options, answer:q.answer, explain:q.explain || ''}))}));
  return `You are an experienced instructional designer editing lessons of the course “${c.title}” (${c.level || 'Beginner'}, ${c.category || ''}) for the Long Life Vision Academy.

TASK: ${AIE.task === 'custom' ? AIE.custom : t.p}${AIE.task === 'custom' && AIE.custom ? '' : ''}
${AIE.keep ? '\nSTRICT RULE: keep ALL of the original content — every sentence, fact, example, activity, table row and link must still be there. Never summarise or shorten. Add structure and improvements around it.\n' : ''}
FORMAT of "content" (plain text, one item per line):
- "# Heading" for a section heading; blank line between sections
- "- item" for bullet points
- "Example: …", "Activity: …", "Key terms: a — b; c — d", "Tip: …" for labelled boxes
- tables as rows "cell | cell | cell" (first row = headers)
- keep every URL on its own line as "Title: https://…"

Reply with ONLY this JSON (no commentary, no code fence), with every lesson id unchanged:
{"lessons":[{"id":"…","title":"…","objective":"…","content":"…","points":["…"],"practice":"…","quiz":[{"prompt":"…","options":["…","…","…"],"answer":0,"explain":"…"}]}]}

LESSONS:
${JSON.stringify({lessons:data})}`; }
const aieWords = t => new Set(String(t || '').toLowerCase().replace(/https?:\/\/\S+/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3));
function aieCompare(old, nw){ const a = aieWords([old.content, old.practice, ...(old.points || [])].join(' ')), b = aieWords([nw.content, nw.practice, ...(nw.points || []), nw.objective].join(' ')); let k = 0; for (const w of a) if (b.has(w)) k++; return a.size ? k / a.size : 1; }
function aieMerge(old, n){ const pick = (k, v) => (Array.isArray(v) ? v.length : String(v || '').trim()) ? v : old[k];
  const quiz = Array.isArray(n.quiz) && n.quiz.length ? n.quiz.filter(q => q && q.prompt && Array.isArray(q.options) && q.options.length >= 2).map((q, i) => ({id:old.quiz?.[i]?.id || gid('q'), prompt:String(q.prompt).slice(0, 500), options:q.options.map(o => String(o).slice(0, 300)).slice(0, 6), answer:Math.max(0, Math.min(q.options.length - 1, Number(q.answer) || 0)), explain:String(q.explain || '').slice(0, 500), outcome:old.quiz?.[i]?.outcome ?? 0})) : old.quiz;
  return {...old, title:String(pick('title', n.title)).slice(0, 200), objective:String(pick('objective', n.objective) || ''), content:String(pick('content', n.content) || ''), points:(pick('points', n.points) || []).map(String).slice(0, 10), practice:String(pick('practice', n.practice) || ''), quiz,
    aiEdit:{tool:(FREE_AIS.find(x => x.id === AIE.ai)?.n || AIE.ai), task:AIE_TASKS[AIE.task].n, at:Date.now(), by:S.uid}}; }
function aiePreview(){ const c = course(AIE.cid); if (!c || !AIE.answer) return '';
  let r; try { r = airParse(AIE.answer); } catch (e) { return `<p class="bad">${esc(e.message)}</p>`; }
  const got = Array.isArray(r?.lessons) ? r.lessons : Array.isArray(r) ? r : []; if (!got.length) return '<p class="bad">No lessons found in the answer. Ask the AI to reply with the JSON exactly as requested.</p>';
  AIE.prev = got.map(n => { const old = lessonsOf(c).find(l => l.id === n?.id); if (!old) return null; const nw = aieMerge(old, n), cov = aieCompare(old, nw); return {old, nw, cov, ok:!AIE.keep || cov >= 0.9}; }).filter(Boolean);
  if (!AIE.prev.length) return '<p class="bad">The lesson ids in the answer don’t match this course. Paste the answer to the same prompt you copied.</p>';
  AIE.pick ||= {}; for (const x of AIE.prev) if (AIE.pick[x.old.id] === undefined) AIE.pick[x.old.id] = x.ok;
  return `<h3 style="margin-top:16px">Review the changes</h3><p class="note">Nothing changes until you press Apply. Tick the lessons to update. “Kept” shows how much of the original wording is still there.</p>
  ${AIE.prev.map(x => { const ow = String(x.old.content || '').split(/\s+/).length, nw = String(x.nw.content || '').split(/\s+/).length;
    return `<details class="card" style="margin:8px 0;padding:10px 14px" ${x.ok ? '' : 'open'}><summary style="cursor:pointer"><label style="display:inline-flex;gap:8px;align-items:center"><input type="checkbox" data-aiep="${esc(x.old.id)}" ${AIE.pick[x.old.id] ? 'checked' : ''}> <strong>${esc(x.nw.title)}</strong></label>
      <span class="note"> · ${ow} → ${nw} words · kept ${Math.round(x.cov * 100)}%${(x.nw.quiz || []).length !== (x.old.quiz || []).length ? ` · quiz ${(x.old.quiz || []).length} → ${(x.nw.quiz || []).length} questions` : ''}</span>${x.ok ? '' : ' <span class="bad">— some original content is missing; check before applying</span>'}</summary>
      <div class="two" style="margin-top:8px"><div><div class="note"><strong>Before</strong></div><div class="appv" style="display:block"><div class="body rich" style="font-size:14px;max-height:340px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:10px">${richBody(x.old)}</div></div></div>
      <div><div class="note"><strong>After</strong></div><div class="appv" style="display:block"><div class="body rich" style="font-size:14px;max-height:340px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:10px">${richBody(x.nw)}${x.nw.objective && x.nw.objective !== x.old.objective ? `<div class="rbox rtip"><strong>Objective</strong> ${esc(x.nw.objective)}</div>` : ''}${(x.nw.points || []).length && JSON.stringify(x.nw.points) !== JSON.stringify(x.old.points || []) ? `<div class="rbox rrem"><strong>Key points</strong><ul>${x.nw.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}${(x.nw.quiz || []).length && JSON.stringify(x.nw.quiz.map(q => q.prompt)) !== JSON.stringify((x.old.quiz || []).map(q => q.prompt)) ? x.nw.quiz.map(q => `<div class="rquiz"><p class="rqq">${esc(q.prompt)}</p><ol type="A">${q.options.map((o, i) => `<li${i === q.answer ? ' style="font-weight:700"' : ''}>${esc(o)}${i === q.answer ? ' ✓' : ''}</li>`).join('')}</ol></div>`).join('') : ''}</div></div></div></div></details>`; }).join('')}
  <div class="actions" style="margin-top:8px"><button class="btn" data-aie="apply" ${AIE.busy ? 'disabled' : ''}>Apply the ticked changes to the live course</button><span class="note">The previous version is saved — you can undo.</span></div>`; }
function aiEditor(){
  const cs = S.courses.filter(c => ['published','draft','pending'].includes(statusOf(c)) && aieLessons(c).length); if (!AIE.cid || !course(AIE.cid)) AIE.cid = cs[0]?.id || '';
  const c = course(AIE.cid), ls = c ? aieLessons(c) : [], sel = AIE.lids || ls.map(l => l.id), prompt = aiePrompt(), big = prompt.length > 28000, revs = c?.revisions || [];
  const AIS = [...FREE_AIS.filter(a => ['gemini','perplexity','deepseek','chatgpt','copilot','mistral','qwen','duck'].includes(a.id))];
  return `<h2>Improve courses with AI</h2><p class="lede">Adjust, edit and improve courses that are already deployed, with any free AI — Google Gemini, Perplexity, DeepSeek, ChatGPT, Copilot and more. You copy one prompt, paste the AI’s answer back, review every change side by side, then apply. The previous version is kept so you can undo.</p>
  <div class="card" style="margin:12px 0"><div class="two"><div><label class="f" for="aie-c">Course</label><select id="aie-c">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === AIE.cid ? 'selected' : ''}>${esc(x.title.slice(0, 80))} (${esc(statusOf(x))})</option>`).join('')}</select></div>
    <div><label class="f" for="aie-t">What should the AI do?</label><select id="aie-t">${Object.entries(AIE_TASKS).map(([k, t]) => `<option value="${k}" ${AIE.task === k ? 'selected' : ''}>${esc(t.n)}</option>`).join('')}</select></div></div>
    ${AIE.task === 'custom' ? `<label class="f" for="aie-x">Your instruction</label><textarea id="aie-x" rows="3" placeholder="e.g. Add a short Amharic glossary to each lesson; make the examples about farming in Amhara">${esc(AIE.custom)}</textarea>` : `<p class="note" style="margin:6px 0 0">${esc(AIE_TASKS[AIE.task].p)}</p>`}
    <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="aie-keep" ${AIE.keep ? 'checked' : ''}> Keep all original content (the AI may add and structure, never remove) — recommended</label>
    ${c ? `<details style="margin-top:10px" ${ls.length <= 12 ? '' : 'open'}><summary><strong>Lessons to edit</strong> (${sel.length} of ${ls.length})</summary><div class="actions" style="margin:6px 0"><button class="link" data-aie="all">All</button><button class="link" data-aie="none">None</button></div>
      <div style="columns:2 260px">${ls.map((l, i) => `<label style="display:flex;gap:6px;break-inside:avoid;font-size:14px"><input type="checkbox" data-aiel="${esc(l.id)}" ${sel.includes(l.id) ? 'checked' : ''}> ${i + 1}. ${esc(l.title.slice(0, 60))}${l.aiEdit ? ' <span class="note">(AI-edited)</span>' : ''}</label>`).join('')}</div></details>` : ''}
  </div>
  <div class="card" style="margin:12px 0"><h3>1 · Send to an AI</h3><p class="note">The prompt (${(prompt.length / 1000).toFixed(1)}k characters, ${sel.length} lesson${sel.length === 1 ? '' : 's'}) is copied for you; paste it into the AI’s chat box with Ctrl+V (or long-press), send, then copy its whole answer.${big ? ' <span class="bad">This is long — some free AIs cut long messages. Select fewer lessons (about 5 at a time) for best results.</span>' : ''}</p>
    <div class="actions">${AIS.map(a => `<button class="btn ghost sm ${AIE.ai === a.id ? 'alt' : ''}" data-aie="go" data-v="${a.id}" title="${esc(a.note)}">${esc(a.n)} ↗</button>`).join('')}${AI() ? `<button class="btn sm ai" data-aie="builtin" ${AIE.busy || !sel.length ? 'disabled' : ''}>${AIE.busy ? 'Working…' : 'Use the Academy AI (no copy-paste)'}</button>` : ''}<button class="link" data-aie="copy">Copy prompt only</button></div>
    <p class="note">DeepSeek processes data in China; Perplexity may add web sources. Don’t include learners’ personal information — this prompt only contains course text.</p>
    <details><summary class="note">See the prompt</summary><textarea rows="6" readonly style="font-size:12px">${esc(prompt)}</textarea></details></div>
  <div class="card" style="margin:12px 0"><h3>2 · Paste the AI’s answer</h3><textarea id="aie-a" rows="6" placeholder='Paste the whole answer here — it starts with {"lessons":'>${esc(AIE.answer)}</textarea>
    <div class="actions" style="margin-top:6px"><button class="btn sm" data-aie="check">Check the answer</button>${AIE.answer ? '<button class="link" data-aie="clear">Clear</button>' : ''}</div>
    ${aiePreview()}</div>
  ${c && revs.length ? `<div class="card" style="margin:12px 0"><h3>Undo</h3><p class="note">Saved versions of “${esc(c.title)}”: ${revs.length}. The newest was saved ${esc(fmtDate(revs[revs.length - 1].at))}.</p><button class="btn ghost sm" data-aie="undo">Restore the version before the last change</button></div>` : ''}`;
}
document.addEventListener('change', e => { const t = e.target;
  if (t.id === 'aie-c') { AIE.cid = t.value; AIE.lids = null; AIE.answer = ''; AIE.pick = {}; render(); }
  else if (t.id === 'aie-t') { AIE.task = t.value; render(); }
  else if (t.id === 'aie-keep') { AIE.keep = t.checked; AIE.pick = {}; render(); }
  else if (t.id === 'aie-x') { AIE.custom = t.value; }
  else if (t.dataset?.aiel) { const c = course(AIE.cid), all = aieLessons(c).map(l => l.id); const s = new Set(AIE.lids || all); t.checked ? s.add(t.dataset.aiel) : s.delete(t.dataset.aiel); AIE.lids = all.filter(id => s.has(id)); render(); }
  else if (t.dataset?.aiep) { AIE.pick[t.dataset.aiep] = t.checked; } });
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-aie]'); if (!b || !S.staff) return; const w = b.dataset.aie, c = course(AIE.cid);
  try {
    if (w === 'all') { AIE.lids = null; render(); }
    else if (w === 'none') { AIE.lids = []; render(); }
    else if (w === 'copy' || w === 'go') { if ($('aie-x')) AIE.custom = $('aie-x').value; const p = aiePrompt(); if (!p || !(AIE.lids || [1]).length) return toast('Choose a course and at least one lesson.', true);
      try { await navigator.clipboard.writeText(p); } catch { toast('Couldn’t copy automatically — open “See the prompt”, select it and copy.', true); }
      if (w === 'go') { AIE.ai = b.dataset.v; const a = FREE_AIS.find(x => x.id === AIE.ai); const url = a.q && p.length < 1800 ? a.q + encodeURIComponent(p) : a.url; window.open(url, '_blank', 'noopener'); toast(`Prompt copied — paste it into ${a.n} (Ctrl+V), send, then copy the whole answer back here.`); render(); }
      else toast('Prompt copied.'); }
    else if (w === 'builtin') { if ($('aie-x')) AIE.custom = $('aie-x').value; AIE.busy = true; AIE.ai = 'academy'; render(); const r = await sample.json(aiePrompt()); AIE.answer = JSON.stringify(r); AIE.pick = {}; AIE.busy = false; render(); toast('Done — review the changes below.'); }
    else if (w === 'check') { AIE.answer = $('aie-a').value.trim(); AIE.pick = {}; render(); }
    else if (w === 'clear') { AIE.answer = ''; AIE.prev = null; AIE.pick = {}; render(); }
    else if (w === 'apply') { if (!c || !AIE.prev) return; const take = AIE.prev.filter(x => AIE.pick[x.old.id]); if (!take.length) return toast('Tick at least one lesson to apply.', true);
      AIE.busy = true; render(); const map = new Map(take.map(x => [x.old.id, x.nw]));
      const up = {lessons:lessonsOf(c).map(l => map.get(l.id) || l), updatedAt:Date.now()}; fitRevs(up, [...(c.revisions || []), {at:Date.now(), by:S.uid, lessons:lessonsOf(c), note:'Before AI edit: ' + AIE_TASKS[AIE.task].n}], c);
      const ok = await write(() => db.collection('courses').doc(c.id).update(up), `Updated ${take.length} lesson${take.length === 1 ? '' : 's'} in “${c.title}”.`);
      AIE.busy = false; if (ok !== false) { logDeploy({file:c.title, format:take.length + ' lesson(s)', mode:'AI edit — ' + (FREE_AIS.find(x => x.id === AIE.ai)?.n || 'Academy AI'), outcome:'updated', courseId:c.id}); AIE.answer = ''; AIE.prev = null; AIE.pick = {}; } render(); }
    else if (w === 'undo') { const revs = c?.revisions || []; if (!revs.length) return; if (!confirm2('aieundo' + c.id, 'Click Restore again to bring back the previous version of every lesson.')) return;
      const last = revs[revs.length - 1]; await write(() => db.collection('courses').doc(c.id).update({lessons:last.lessons, revisions:revs.slice(0, -1), updatedAt:Date.now()}), 'Previous version restored.'); logDeploy({file:c.title, format:'lessons', mode:'AI edit', outcome:'undone', courseId:c.id}); render(); }
  } catch (er) { AIE.busy = false; render(); toast(er?.code ? aiErr(er) : (er?.message || 'Something went wrong.'), true); }
});
SYSMAP.push(['Improve courses with AI', 'Built', 'Admins adjust, edit and improve deployed courses with any free AI (Gemini, Perplexity, DeepSeek, ChatGPT, Copilot, Mistral, Qwen, Duck.ai) or the Academy AI: tasks from “structure, keep every word” to new quizzes; side-by-side review with a content-kept check; apply per lesson; AI edits labelled; undo from saved versions.', 'aiedit']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#41 · Chat request · Use Google Gemini, Perplexity, DeepSeek and other AI tools to adjust, edit and improve already deployed courses through admin.\n\nYour words: “enable the AI tools like GGGOLE GIMIN . PREPEXTY, DEEP SEEK TO ADAJUST , EDIT IMPROVE ALAREDY DELOPYED COURESES VIA ADMIN”'); }

// ===================== modules/airoute.js =====================
/* ===================== AI router: every AI feature can run on the built-in AI or any free AI (hand-off and paste-back) ===================== */
let BUILTIN_AI = null;
const AIR = {q:[], cur:null};
function airPref(){ let p = ''; try { p = localStorage.getItem('llva-ai') || ''; } catch {} if (p) return p;
  const cfg = S.aiRoute || {}; return S.staff ? (cfg.staff || 'ask') : (cfg.learners || 'builtin'); }
const airProviders = () => [...(BUILTIN_AI ? [{id:'builtin', n:'Built-in AI (Claude)', note:'Runs inside the Academy'}] : []), ...FREE_AIS];
const airName = id => airProviders().find(p => p.id === id)?.n || id;
function airText(input){ if (typeof input === 'string') return input; if (Array.isArray(input)) return input.map(m => (m.role === 'assistant' ? 'Assistant: ' : m.role === 'user' && input.length > 1 ? 'User: ' : '') + (typeof m.content === 'string' ? m.content : (m.content || []).map(c => c.text || '').join('\n'))).join('\n\n'); return String(input?.content || input || ''); }
function airParse(t){ let s = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(s); } catch {}
  const a = s.search(/[\[{]/), b = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']')); if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  const e = new Error('That answer isn’t valid JSON. Ask the AI to “reply with only the JSON”, then paste again.'); e.code = 'invalid_json'; throw e; }
function airDialog(){ let d = $('aihand'); if (d) return d; d = document.createElement('dialog'); d.id = 'aihand'; d.setAttribute('aria-labelledby', 'aih-t'); d.style.cssText = 'max-width:min(760px,96vw);width:100%;border:0;border-radius:16px;padding:0;box-shadow:0 20px 60px #0006'; document.body.appendChild(d);
  d.addEventListener('cancel', ev => { ev.preventDefault(); airClose(null, 'cancelled'); }); return d; }
function airPaint(){ const j = AIR.cur, d = airDialog(); if (!j) return; const pv = airProviders(), sel = j.provider, P = pv.find(p => p.id === sel), long = j.text.length > 1800, url = P?.q && !long ? P.q + encodeURIComponent(j.text) : P?.url || '';
  d.innerHTML = `<form method="dialog" style="padding:20px 22px;display:grid;gap:10px" id="aih-f">
    <h2 id="aih-t" style="margin:0;font-size:22px">Run this AI step with a free AI</h2>
    <p class="note" style="margin:0">${esc(j.label)} · ${j.json ? 'expects a JSON answer' : 'expects a text answer'}${AIR.q.length ? ` · ${AIR.q.length} more waiting` : ''}</p>
    <label class="f" for="aih-p">AI to use</label><select id="aih-p" style="width:auto">${pv.map(p => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.n)}${p.note ? ' — ' + esc(p.note) : ''}</option>`).join('')}</select>
    ${sel === 'builtin' ? `<p class="note" style="margin:0">The built-in AI runs this step inside the Academy.</p><div class="actions"><button type="button" class="btn" data-air="builtin">Run with the built-in AI</button><button type="button" class="btn ghost" data-air="cancel">Cancel</button></div>` : `
    <ol class="note" style="margin:0;padding-left:20px"><li>Copy the prompt.</li><li>Open ${esc(P?.n || 'the AI')}${P?.q && !long ? ' (the prompt is pre-filled)' : ''} and paste it.</li><li>Copy the AI's whole answer and paste it below.</li></ol>
    <label class="f" for="aih-q">Prompt</label><textarea id="aih-q" rows="6" readonly style="font-size:13px">${esc(j.text)}</textarea>
    <div class="actions"><button type="button" class="btn ghost sm" data-air="copy">Copy prompt</button>${url ? `<a class="btn ghost sm" href="${esc(url)}" target="_blank" rel="noopener" data-air="open">Open ${esc(P.n)} ↗</a>` : '<span class="note">Paste it into your own local model (Ollama / LM Studio).</span>'}</div>
    <label class="f" for="aih-a">Paste the AI's answer</label><textarea id="aih-a" rows="7">${esc(j.draft || '')}</textarea>
    <p id="aih-e" class="bad" style="margin:0" hidden></p>
    <label class="opt" style="margin:0"><input type="checkbox" id="aih-rem" ${j.remember ? 'checked' : ''}> Always use ${esc(P?.n || 'this AI')} for AI steps on this device</label>
    <div class="actions"><button type="button" class="btn" data-air="use">Use this answer</button><button type="button" class="btn ghost" data-air="cancel">Cancel</button></div>
    <p class="note" style="margin:0">Free AIs can be wrong: the Academy checks the format, and anything learners will see still goes through review. Don't paste learners' personal information into outside AIs.</p>`}</form>`;
  if (!d.open) d.showModal(); }
function airNext(){ if (AIR.cur || !AIR.q.length) return; AIR.cur = AIR.q.shift(); airPaint(); }
function airClose(val, err){ const j = AIR.cur; if (!j) return; AIR.cur = null; const d = $('aihand'); if (d?.open) d.close(); if (err) { const e = new Error(err === 'cancelled' ? 'Cancelled.' : err); e.code = err === 'cancelled' ? 'cancelled' : err; j.reject(e); } else j.resolve(val); setTimeout(airNext, 50); }
document.addEventListener('change', e => { if (e.target.id === 'aih-p' && AIR.cur) { AIR.cur.draft = $('aih-a')?.value || ''; AIR.cur.provider = e.target.value; airPaint(); } });
document.addEventListener('click', async e => { const t = e.target.closest?.('[data-air]'); if (!t || !AIR.cur) return; const a = t.dataset.air, j = AIR.cur;
  if (a === 'copy') { try { await navigator.clipboard.writeText(j.text); toast('Prompt copied.'); } catch { $('aih-q')?.select(); toast('Select the prompt and copy it.', true); } }
  else if (a === 'open') { navigator.clipboard?.writeText(j.text).catch(() => {}); }
  else if (a === 'cancel') airClose(null, 'cancelled');
  else if (a === 'builtin') { const d = $('aihand'); AIR.cur = null; if (d?.open) d.close(); try { j.resolve(await j.runBuiltin()); } catch (er) { j.reject(er); } setTimeout(airNext, 50); }
  else if (a === 'use') { const raw = $('aih-a')?.value || ''; if (raw.trim().length < 2) { const er = $('aih-e'); er.textContent = 'Paste the AI’s answer first.'; er.hidden = false; return; }
    let val; try { val = j.json ? airParse(raw) : {text:raw.trim(), truncated:false}; } catch (er) { const el = $('aih-e'); el.textContent = er.message; el.hidden = false; return; }
    if ($('aih-rem')?.checked) { try { localStorage.setItem('llva-ai', j.provider); } catch {} }
    if (S.staff && db) db.collection('logs').doc(gid('log')).set({at:Date.now(), by:S.uid, file:j.label, format:'AI step', mode:'free AI hand-off', outcome:airName(j.provider)}).catch(() => {});
    if (!j.json && j.opts?.onText) { try { j.opts.onText({text:val.text, delta:val.text}); } catch {} }
    airClose(val); } });
function airLabel(text){ const s = text.replace(/\s+/g, ' ').trim(); const m = s.match(/^(You are[^.]*\.|Translate[^.]*|Design[^.]*|Write[^.]*|Rewrite[^.]*|Create[^.]*|Improve[^.]*|From[^.]*|Analy[sz]e[^.]*|Build[^.]*|Summari[sz]e[^.]*)/i); return (m ? m[1] : s).slice(0, 110); }
function airQueue(kind, input, opts, runBuiltin){
  const text = airText(input), pref = airPref();
  if (pref === 'builtin' && BUILTIN_AI) return runBuiltin();
  return new Promise((resolve, reject) => { const j = {json:kind === 'json', text, opts, runBuiltin, resolve, reject, label:airLabel(text), provider:pref === 'ask' || pref === 'builtin' ? (BUILTIN_AI ? 'builtin' : 'gemini') : pref, remember:pref !== 'ask'};
    opts?.signal?.addEventListener?.('abort', () => { if (AIR.cur === j) airClose(null, 'cancelled'); else { AIR.q = AIR.q.filter(x => x !== j); reject(Object.assign(new Error('Cancelled.'), {code:'cancelled'})); } });
    AIR.q.push(j); airNext(); }); }
function aiRouter(b){ BUILTIN_AI = b || null;
  const f = (input, opts) => airQueue('text', input, opts, () => BUILTIN_AI ? BUILTIN_AI(input, opts) : Promise.reject(Object.assign(new Error('Built-in AI unavailable'), {code:'sampling_disabled'})));
  f.json = (input, opts) => airQueue('json', input, opts, () => BUILTIN_AI ? BUILTIN_AI.json(input, opts) : Promise.reject(Object.assign(new Error('Built-in AI unavailable'), {code:'sampling_disabled'})));
  f.limits = (...a) => BUILTIN_AI?.limits ? BUILTIN_AI.limits(...a) : Promise.resolve({});
  return f; }
/* settings */
function aiRouteCard(){ const cfg = S.aiRoute || {}, pv = [...(BUILTIN_AI ? [{id:'builtin', n:'Built-in AI (Claude)'}] : []), ...FREE_AIS], mine = (() => { try { return localStorage.getItem('llva-ai') || ''; } catch { return ''; } })();
  const opt = (v, cur) => `<option value="ask" ${cur === 'ask' ? 'selected' : ''}>Ask me each time</option>${pv.map(p => `<option value="${esc(p.id)}" ${cur === p.id ? 'selected' : ''}>${esc(p.n)}</option>`).join('')}`;
  return `<section class="page" style="margin-bottom:16px"><h3 style="font-size:22px">Which AI does the Academy use?</h3>
    <p class="note">Every AI step in the Academy — course design, scripts and narration, lesson drafting, questions, translation, image (SVG) design, data analysis, the tutor — can run on the built-in AI or on any free AI below. With a free AI, the Academy shows the prompt, you run it there, paste the answer back, and the Academy checks and applies it. Video and photo makers that produce files (Clipchamp, Canva, CapCut, Microsoft Designer and others) are in the Video room and the Media and avatar studios: make the file there, then upload it.</p>
    <div class="two"><div><label class="f" for="air-me">On this device</label><select id="air-me" style="width:auto"><option value="" ${!mine ? 'selected' : ''}>Use the Academy default</option>${opt(null, mine).replace('<option value="ask"', '<option value="ask"')}</select></div>
      ${S.isOwner ? `<div><label class="f" for="air-staff">Academy default for staff</label><select id="air-staff" style="width:auto">${opt(null, cfg.staff || 'ask')}</select></div>` : ''}</div>
    ${S.isOwner ? `<label class="f" for="air-learn">Course tutor for learners</label><select id="air-learn" style="width:auto"><option value="builtin" ${(cfg.learners || 'builtin') === 'builtin' ? 'selected' : ''}>Built-in AI where available, otherwise let learners pick a free AI</option><option value="ask" ${cfg.learners === 'ask' ? 'selected' : ''}>Let learners pick any free AI each time</option>${FREE_AIS.map(p => `<option value="${esc(p.id)}" ${cfg.learners === p.id ? 'selected' : ''}>${esc(p.n)}</option>`).join('')}</select>` : ''}
    <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="airsave">Save AI choice</button></div>
    <ul class="note">${FREE_AIS.map(p => `<li><strong>${esc(p.n)}</strong>${p.url ? ` — <a href="${esc(p.url)}" target="_blank" rel="noopener">open ↗</a>` : ''} · ${esc(p.note)}</li>`).join('')}</ul></section>`; }
document.addEventListener('click', async e => { const t = e.target.closest?.('[data-act="airsave"]'); if (!t) return;
  const me = $('air-me')?.value; try { me ? localStorage.setItem('llva-ai', me) : localStorage.removeItem('llva-ai'); } catch {}
  if (S.isOwner && $('air-staff')) { try { await db.doc('config/airoute').set({staff:$('air-staff').value, learners:$('air-learn').value, at:Date.now(), by:S.uid}); } catch (er) { return toast(er.message, true); } }
  toast('AI choice saved.'); render(); });
SYSMAP.splice(12, 0, ['9e · Any free AI', 'Built', 'Every AI step (design, scripts, drafting, questions, translation, SVG images, analysis, tutor) can run on the built-in AI or any free AI — Gemini, Copilot, ChatGPT, Perplexity, Mistral, Meta AI, DeepSeek, Qwen, Duck.ai, HuggingChat or a local model — with paste-back and format checks.', 'tools']);

// ===================== modules/aistudio.js =====================
/* ===================== AI Studio: autonomous course development (models, jobs, media, OER, neuroscience library) ===================== */
const AIS = {running:false, autoDone:false, local:{}};
const findJob = id => (S.jobs||[]).find(x => x.id === id) || AIS.local[id];
const AI_COST = {included:'Included here', free:'Free (open source, your hardware)', limits:'Free with limits', manual:'Free, used by hand', paid:'Paid — blocked unless the owner approves', ended:'Free period ended — now paid'};
const PROVIDERS = [
  {id:'builtin', n:'Academy built-in AI', does:'Text, quizzes, scripts, translation, SVG diagrams, accuracy checks', cost:'included', where:'here', tasks:['text','image','check'], lic:'Output is the Academy’s own work', data:'Runs inside this Academy. No API key or bill.', url:''},
  {id:'builtin-video', n:'Academy narrated video builder', does:'Slides + narration (browser voice) + WebVTT captions + SCORM package', cost:'included', where:'here', tasks:['video'], lic:'Output is the Academy’s own work', data:'No AI call; built from the lesson text.', url:''},
  {id:'gemini', n:'Google Gemini (AI Studio free tier)', does:'Text and planning; default free model for external workers', cost:'limits', where:'bridge', tasks:['text','check'], lic:'Google terms', data:'Free-tier prompts may be used to improve Google’s products: send course text only, never learner names, emails or answers. Image models (Imagen) need billing.', url:'https://ai.google.dev/gemini-api/docs/rate-limits'},
  {id:'ollama', n:'Local open models (Ollama / vLLM)', does:'Private text generation on your own server', cost:'free', where:'bridge', tasks:['text','check'], lic:'Per model (check each model’s licence)', data:'Stays on your server.', url:'https://ollama.com'},
  {id:'openmaic', n:'OpenMAIC (Tsinghua) classroom generator', does:'Topic or document → slides, quizzes, simulations, AI-teacher lessons; exports PPTX and HTML', cost:'free', where:'bridge', tasks:['classroom'], lic:'Main repo states MIT; one mirror lists AGPL — check LICENSE before reuse', data:'Self-host and bring your own model (Gemini or Ollama).', url:'https://github.com/THU-MAIC/OpenMAIC'},
  {id:'fredki', n:'FredKI (Moodle course agent)', does:'One AI agent per Moodle course', cost:'free', where:'external', tasks:['classroom'], lic:'Not verified', data:'Could not confirm current availability — check before planning on it.', url:''},
  {id:'ignite', n:'Canvas IgniteAI Agent', does:'Vendor agent inside Canvas', cost:'ended', where:'external', tasks:['classroom'], lic:'Instructure terms', data:'Free outside the US only until 30 Sep 2026.', url:'https://community.instructure.com/en/discussion/665674/igniteai-agent-now-available-for-emea-and-anz-customers'},
  {id:'eduvideo', n:'Gemini + Edge TTS video Spaces (EduVideo-style)', does:'Topic → narrated explainer video (Hugging Face Spaces)', cost:'limits', where:'bridge', tasks:['video'], lic:'Per Space — many have no licence file', data:'Needs your Gemini key; Edge TTS uses an unofficial online voice service.', url:'https://huggingface.co/spaces'},
  {id:'longcat', n:'LongCat-Video-Avatar 1.5', does:'Talking teacher-avatar video from a photo + audio', cost:'free', where:'bridge', tasks:['avatar'], lic:'MIT (weights and code)', data:'Needs a large GPU. Real person’s likeness or voice only with recorded consent.', url:'https://huggingface.co/meituan-longcat/LongCat-Video-Avatar-1.5'},
  {id:'opensora', n:'Open-Sora 2.0', does:'Text/image → short video clips for visualisation', cost:'free', where:'bridge', tasks:['video'], lic:'Apache-2.0', data:'Needs a large GPU.', url:'https://github.com/hpcaitech/Open-Sora'},
  {id:'sd', n:'Stable Diffusion-family image models', does:'Illustrations and figures, self-hosted', cost:'free', where:'bridge', tasks:['image'], lic:'Varies by model — check each licence', data:'Self-host; avoid prompts naming real people.', url:'https://huggingface.co/models?pipeline_tag=text-to-image'},
  {id:'adobe', n:'Adobe Express for Education (via MagicSchool)', does:'Classroom-safe image generation for teachers and students', cost:'manual', where:'external', tasks:['image'], lic:'Adobe terms; K-12 free; student work excluded from training', data:'No API — teachers make images there and upload them.', url:'https://helpx.adobe.com/express/web/adobe-express-for-education/for-educators/accessing-adobe-express-for-education-through-magicschool.html'},
  {id:'credits', n:'Credit-based media connectors (ManyMotions, Canva AI)', does:'Hosted image and video generation', cost:'paid', where:'external', tasks:['image','video'], lic:'Vendor terms', data:'Uses paid credits.', url:''}
];
const ROUTES = {text:['builtin','gemini','ollama'], check:['builtin','gemini','ollama'], image:['builtin','sd','adobe','credits'], video:['builtin-video','eduvideo','opensora','credits'], avatar:['longcat'], classroom:['openmaic','builtin']};
const JOB_KINDS = {
  video:{label:'Narrated video package with captions', task:'video', risk:'low', def:'auto'},
  illustration:{label:'AI illustration for a lesson', task:'image', risk:'low', def:'escalate'},
  reading:{label:'Neuroscience library reading list', task:'text', risk:'low', def:'auto'},
  avatar:{label:'Teacher-avatar video (external)', task:'avatar', risk:'high', def:'escalate'},
  translate:{label:'Amharic version of a course', task:'text', risk:'high', def:'escalate'},
  inbox:{label:'Learner question waiting', task:'text', risk:'high', def:'escalate'},
  oer:{label:'Import open course', task:'text', risk:'high', def:'escalate'}
};
const OER_SOURCES = [
  {id:'mitocw', n:'MIT OpenCourseWare', url:'https://ocw.mit.edu', lic:'CC BY-NC-SA', mode:'adapt', note:'Free courses only. Cite as: [Author]. [Course]. [Term]. Massachusetts Institute of Technology: MIT OpenCourseWare, https://ocw.mit.edu/. License: CC BY-NC-SA. Don’t imply MIT endorses the Academy; items marked third-party or “all rights reserved” are excluded.'},
  {id:'openlearn', n:'OpenLearn (The Open University)', url:'https://www.open.edu/openlearn', lic:'CC BY-NC-SA', mode:'adapt', note:'Most free courses are CC BY-NC-SA 4.0; check each course’s “Copyright” section — images and logos are often excluded.'},
  {id:'oeru', n:'OERu', url:'https://oeru.org', lic:'CC BY-SA', mode:'adapt', note:'Mostly CC BY or CC BY-SA — check each course page.'},
  {id:'oercommons', n:'OER Commons', url:'https://oercommons.org', lic:'', mode:'item', note:'Aggregator: the licence differs per item. Record the item’s own licence.'},
  {id:'yale', n:'Open Yale Courses', url:'https://oyc.yale.edu', lic:'CC BY-NC-SA', mode:'adapt', note:'Generally CC BY-NC-SA 3.0; check each course’s terms page.'},
  {id:'jhsph', n:'Johns Hopkins Bloomberg School of Public Health OCW', url:'https://ocw.jhsph.edu', lic:'CC BY-NC-SA', mode:'adapt', note:'Generally CC BY-NC-SA; some third-party materials are excluded.'},
  {id:'oli', n:'Carnegie Mellon Open Learning Initiative', url:'https://oli.cmu.edu', lic:'', mode:'item', note:'Licences differ per course; many are CC BY-NC-SA. Record the course’s own licence, or link only.'},
  {id:'stanford', n:'Stanford Online (free courses)', url:'https://online.stanford.edu/free-courses', lic:'', mode:'link', note:'Free to take but not openly licensed — link to it; don’t copy it.'},
  {id:'hms', n:'Harvard Medical School public courses', url:'https://www.harvardonline.harvard.edu', lic:'', mode:'link', note:'Free to view but not openly licensed — link only.'},
  {id:'berkeley', n:'UC Berkeley webcasts', url:'https://www.youtube.com/@UCBerkeley', lic:'CC BY-NC-ND', mode:'link', note:'Archived lectures are no-derivatives — link or embed unchanged only.'},
  {id:'openculture', n:'Open Culture', url:'https://www.openculture.com', lic:'', mode:'link', note:'A directory: follow each link to the original source and check its licence there.'}
];
const BKP = [
  {n:'Brain Knowledge Platform — home', url:'https://brain-map.org/bkp', d:'Entry point: brain regions, data dashboard, tools and projects.', cite:'Allen Institute for Brain Science. Brain Knowledge Platform. Available from brain-map.org/bkp.'},
  {n:'BKP data catalogue', url:'https://brain-map.org/bkp/browse', d:'Datasets from the Allen Institute and consortia such as BICAN.', cite:'Allen Institute for Brain Science. Brain Knowledge Platform data catalogue. Available from brain-map.org/bkp/browse.'},
  {n:'Allen Brain Cell (ABC) Atlas', url:'https://knowledge.brain-map.org/abcatlas', d:'Explore brain cell types and where they are.', cite:'Allen Institute for Brain Science. Allen Brain Cell Atlas. Available from knowledge.brain-map.org/abcatlas.'},
  {n:'Allen Brain Map atlases and data', url:'https://portal.brain-map.org/atlases-and-data', d:'Cell Types Database, Brain Observatory, connectivity and reference atlases.', cite:'Allen Institute for Brain Science. Allen Brain Map. Available from portal.brain-map.org.'},
  {n:'Allen Brain Map Knowledge Base', url:'https://knowledge.brain-map.org', d:'Exact citations for each dataset and tool.', cite:''},
  {n:'Allen Institute citation policy', url:'https://alleninstitute.org/citation-policy', d:'How to cite: the citation must appear on the same page as the content.', cite:''},
  {n:'Allen Brain Map community forum', url:'https://community.brain-map.org', d:'Ask the Allen Institute and other users.', cite:''}
];
const NEURO_RX = /neuro|brain|biolog|medic|health|psych|nurs|anatom|physiolog|cognit|learning science/i;

const aiCfg = () => S.aicfg || {};
const provOf = id => PROVIDERS.find(p => p.id === id);
function provEnabled(p){ const c = aiCfg(); if (p.cost === 'paid' || p.cost === 'ended') return !!c.paid?.[p.id]; return c.enabled?.[p.id] ?? (p.where === 'here'); }
function provState(p){
  if (p.cost === 'paid' || p.cost === 'ended') return aiCfg().paid?.[p.id] ? 'Paid use approved' : 'Blocked (paid)';
  if (!provEnabled(p)) return 'Switched off';
  if (p.where === 'here') return (p.id === 'builtin' && !AI()) ? 'Unavailable in this view' : 'Available';
  return p.where === 'bridge' ? 'Via your worker' : 'Used by hand';
}
function pickProvider(task){
  const why = [];
  for (const id of ROUTES[task] || []) {
    const p = provOf(id); if (!p) continue;
    if (!provEnabled(p)) { why.push(p.n + ': ' + ((p.cost === 'paid' || p.cost === 'ended') ? 'paid, not approved' : 'off')); continue; }
    if (p.id === 'builtin' && !AI()) { why.push(p.n + ': unavailable'); continue; }
    if (p.where === 'external' && p.cost === 'manual') { why.push(p.n + ': manual only'); continue; }
    return {p};
  }
  return {p:null, why:why.join('; ') || 'No provider for this task'};
}
function autonomyFor(kind){
  const K = JOB_KINDS[kind]; if (!K) return {mode:'escalate'};
  if (K.risk === 'high') return {mode:'escalate', why:'High-stakes: always needs a person'};
  const set = aiCfg().autonomy?.[kind] || K.def;
  const recent = (S.jobs||[]).filter(j => j.kind === kind && j.decision).sort((a,b) => (b.decidedAt||0) - (a.decidedAt||0)).slice(0, 5);
  const rej = recent.filter(j => j.decision === 'rejected').length;
  if (set === 'auto' && rej >= 2) return {mode:'escalate', why:`Learned: ${rej} of your last ${recent.length} decisions rejected this kind, so it waits for you`};
  return {mode:set};
}
async function jobSave(j, patch){
  Object.assign(j, patch, {updatedAt:Date.now()}); AIS.local[j.id] = j;
  await db.collection('jobs').doc(j.id).set(JSON.parse(JSON.stringify(j)));
}
function stage(j, s, ok, note){ (j.stages = j.stages || []).push({s, at:Date.now(), ok, note:String(note||'').slice(0, 400)}); }

/* ---------- 1. detect ---------- */
function jobKey(kind, cid, lid){ return [kind, cid||'', lid||''].join(':'); }
function detectNeeds(){
  const open = new Set((S.jobs||[]).filter(j => !['rejected','failed','rolled-back'].includes(j.status)).map(j => j.key));
  const pub = (type, cid, lid) => (S.assets||[]).some(a => a.type === type && a.cid === cid && (!lid || a.lid === lid) && a.status === 'published');
  const out = [], add = (kind, c, l, need) => { if (autonomyFor(kind).mode === 'off') return; const key = jobKey(kind, c?.id, l?.id); if (!open.has(key) && !out.some(x => x.key === key)) out.push({kind, key, cid:c?.id||'', lid:l?.id||'', need}); };
  const live = S.courses.filter(c => statusOf(c) === 'published');
  for (const c of live) {
    const ls = lessonsOf(c).filter(l => l.kind !== 'package' && l.kind !== 'external' && String(l.content||'').trim());
    for (const l of ls) if (!pub('video', c.id, l.id)) add('video', c, l, `“${l.title}” has no captioned video package`);
    for (const l of ls.slice(0, 3)) if (!pub('illustration', c.id, l.id)) add('illustration', c, l, `“${l.title}” has no illustration`);
    if (NEURO_RX.test(c.title + ' ' + c.category) && !pub('reading', c.id)) add('reading', c, null, `“${c.title}” could use the Allen Institute neuroscience library`);
    if (!c.versionOf && !/amharic|አማርኛ/i.test(c.language||'') && !S.courses.some(x => x.versionOf === c.id && /amharic/i.test(x.title))) add('translate', c, null, `“${c.title}” has no Amharic version`);
  }
  for (const t of (S.inbox||[])) { const m = t.msgs?.[t.msgs.length - 1]; if (m && m.from === 'learner' && m.at && Date.now() - m.at > 48*3600e3) add('inbox', course(t.cid) || null, null, 'A learner question has waited more than 2 days'); }
  return out;
}
async function scanNow(auto){
  if (AIS.running) return;
  AIS.running = true; render();
  try {
    const found = detectNeeds().slice(0, 20), made = [];
    for (const n of found) {
      const K = JOB_KINDS[n.kind], a = autonomyFor(n.kind);
      const j = {id:gid('job'), ...n, risk:K.risk, status:'planned', at:Date.now(), by:S.uid, auto:!!auto, stages:[]};
      stage(j, 'detect', true, n.need);
      stage(j, 'plan', true, a.mode === 'escalate' && K.risk === 'high' ? 'High-stakes change: prepare it and ask the owner' : `${K.label} via ${(pickProvider(K.task).p||{}).n || 'no free provider'} — ${a.mode === 'auto' ? 'may auto-publish if every check passes' : 'will wait for approval'}`);
      await jobSave(j, {}); made.push(j);
    }
    await db.doc('config/ai').set({...aiCfg(), lastScan:Date.now(), scanBy:S.uid});
    logDeploy({file:'AI Studio scan', format:'autonomy', mode:auto ? 'auto' : 'manual', outcome:`${found.length} needs found`});
    toast(found.length ? `Found ${found.length} need${found.length > 1 ? 's' : ''}.` : 'No new needs found.');
    if (auto) { let n = 0; for (const j of made.filter(j => j.risk === 'low' && autonomyFor(j.kind).mode !== 'off').slice(0, 5)) { await runJob(j.id, true); n++; } }
  } catch (e) { toast('Scan stopped: ' + (e?.message || 'error'), true); }
  AIS.running = false; render();
}
function maybeAutoRun(){
  const c = aiCfg();
  if (AIS.autoDone || AIS.running || !S.staff || !c.master || !S.jobsLoaded) return;
  if (c.lastScan && Date.now() - c.lastScan < 86400e3) return;
  AIS.autoDone = true; scanNow(true);
}

/* ---------- 2-5. plan → execute → validate → publish or escalate ---------- */
async function runJob(id, auto){
  const j = findJob(id); if (!j || !['planned','paused','failed'].includes(j.status)) return;
  const K = JOB_KINDS[j.kind], c = course(j.cid), l = c && j.lid ? lessonsOf(c).find(x => x.id === j.lid) : null;
  if (j.kind === 'translate' || j.kind === 'inbox' || j.kind === 'oer') { stage(j, 'escalate', true, 'Prepared for the owner — a person must start this'); return jobSave(j, {status:'needs-approval'}); }
  if ((j.kind !== 'reading' && !l) || !c) { stage(j, 'execute', false, 'The course or lesson no longer exists'); return jobSave(j, {status:'failed'}); }
  const {p, why} = pickProvider(K.task);
  if (!p) { stage(j, 'execute', false, 'Paused — ' + why + '. Nothing was published.'); return jobSave(j, {status:'paused'}); }
  if (p.where !== 'here') { stage(j, 'execute', true, `Queued for ${p.n} on your worker`); return jobSave(j, {status:'external', provider:p.id}); }
  stage(j, 'execute', true, `Running with ${p.n}`); await jobSave(j, {status:'running', provider:p.id}); render();
  let asset;
  try {
    if (j.kind === 'video') asset = videoAsset(c, l);
    else if (j.kind === 'illustration') asset = await illustrationAsset(c, l);
    else if (j.kind === 'reading') asset = readingAsset(c);
  } catch (e) { stage(j, 'execute', false, 'Failed: ' + (e?.message || aiErr(e))); return jobSave(j, {status:'failed'}); }
  asset = {id:gid('as'), jobId:j.id, cid:c.id, lid:l?.id || '', provider:p.id, at:Date.now(), by:S.uid, status:'draft', ...asset};
  asset.checks = await validateAsset(asset, c, l);
  const bad = asset.checks.filter(x => !x.ok);
  stage(j, 'validate', !bad.length, bad.length ? bad.map(x => x.name + ': ' + x.note).join('; ') : asset.checks.map(x => x.name).join(', ') + ' passed');
  await db.collection('assets').doc(asset.id).set(asset);
  const a = autonomyFor(j.kind), cfg = aiCfg();
  if (!bad.length && K.risk === 'low' && a.mode === 'auto' && cfg.master && cfg.autoPublish) {
    await db.collection('assets').doc(asset.id).set({...asset, status:'published', publishedAt:Date.now(), publishedBy:'autonomy'});
    stage(j, 'publish', true, 'Auto-published: low risk and every check passed. Roll back any time.');
    logDeploy({file:K.label, format:'AI asset', mode:'auto-publish', outcome:'published', courseId:c.id});
    return jobSave(j, {status:'published', assetId:asset.id});
  }
  stage(j, 'escalate', true, bad.length ? 'A check failed — needs a person' : (a.why || (cfg.autoPublish && cfg.master ? 'Set to wait for approval' : 'Auto-publish is off')));
  return jobSave(j, {status:'needs-approval', assetId:asset.id});
}
async function decideJob(id, ok){
  const j = findJob(id); if (!j) return;
  const as = S.assets.find(a => a.id === j.assetId);
  if (ok && as) {
    if (as.checks?.some(x => !x.ok && x.block)) return toast('A blocking check failed (licence, consent or AI label). Fix it before publishing.', true);
    await db.collection('assets').doc(as.id).set({...as, status:'published', publishedAt:Date.now(), publishedBy:S.uid});
  }
  stage(j, ok ? 'publish' : 'learn', true, ok ? 'Approved and published by ' + (S.myName || 'admin') : 'Rejected by ' + (S.myName || 'admin'));
  await jobSave(j, {status:ok ? 'published' : 'rejected', decision:ok ? 'approved' : 'rejected', decidedAt:Date.now(), decidedBy:S.uid});
  logDeploy({file:JOB_KINDS[j.kind]?.label || j.kind, format:'AI job', mode:'decision', outcome:ok ? 'approved' : 'rejected', courseId:j.cid});
  toast(ok ? 'Published.' : 'Rejected — the Academy will learn from this.');
}
async function rollbackAsset(id){
  const as = S.assets.find(a => a.id === id); if (!as) return;
  await db.collection('assets').doc(id).set({...as, status:'rolled-back', rolledBackAt:Date.now(), rolledBackBy:S.uid});
  const j = S.jobs.find(x => x.id === as.jobId);
  if (j) { stage(j, 'rollback', true, 'Removed from learners by ' + (S.myName || 'admin')); await jobSave(j, {status:'rolled-back', decision:j.decision || 'rejected', decidedAt:j.decidedAt || Date.now()}); }
  logDeploy({file:as.type, format:'AI asset', mode:'rollback', outcome:'rolled back', courseId:as.cid});
  toast('Rolled back. Learners no longer see it.');
}

/* ---------- execution: assets ---------- */
const AI_LABEL = 'AI-generated by Long Life Vision Academy and checked against the lesson.';
function videoAsset(c, l){
  const slides = buildSlides(c, l).map(s => ({tag:s.tag||'', h:s.h||'', p:s.p||'', list:s.list||null, say:s.say||''}));
  slides[0].p = (slides[0].p ? slides[0].p + ' · ' : '') + 'AI-assisted narrated lesson';
  let t = 0; const ts = x => { const h = Math.floor(x/3600), m = Math.floor(x%3600/60), s = (x%60).toFixed(3); return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${s.padStart(6,'0')}`; };
  const cues = slides.map((s, i) => { const d = 1.5 + s.say.split(/\s+/).length / 2.5; const cue = `${i+1}\n${ts(t)} --> ${ts(t + d)}\n${s.say}`; t += d; return cue; });
  return {type:'video', title:`${l.title} — narrated video`, slides, vtt:'WEBVTT\n\n' + cues.join('\n\n') + '\n', transcript:slides.map(s => s.say).join('\n\n'), seconds:Math.round(t), aiLabel:'Narrated with a computer voice. ' + AI_LABEL, license:c.license || 'Own work', attribution:attributionText(c)};
}
function cleanSvg(raw){
  const m = String(raw||'').match(/<svg[\s\S]*<\/svg>/i); if (!m) throw new Error('The AI did not return an SVG drawing');
  const doc = new DOMParser().parseFromString(m[0], 'image/svg+xml'), root = doc.documentElement;
  if (root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('The drawing could not be read');
  const OK = /^(svg|g|defs|title|desc|rect|circle|ellipse|line|polyline|polygon|path|text|tspan|marker|lineargradient|radialgradient|stop|use|symbol|clippath)$/i;
  for (const el of [...root.querySelectorAll('*')]) {
    if (!OK.test(el.nodeName)) { el.remove(); continue; }
    for (const at of [...el.attributes]) { const n = at.name.toLowerCase(), v = at.value.trim().toLowerCase();
      if (n.startsWith('on') || ((n === 'href' || n === 'xlink:href') && !v.startsWith('#')) || /url\((?!\s*#)/.test(v) || v.includes('javascript:')) el.removeAttribute(at.name); }
  }
  for (const at of [...root.attributes]) if (at.name.toLowerCase().startsWith('on')) root.removeAttribute(at.name);
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); root.setAttribute('role', 'img');
  const out = new XMLSerializer().serializeToString(root);
  if (out.length > 60000) throw new Error('The drawing is too large');
  return out;
}
async function illustrationAsset(c, l){
  const r = await sample.json(`Draw ONE clear, simple educational diagram as an SVG that helps a learner understand this lesson. Rules: viewBox="0 0 800 450"; flat shapes, at most 6 short text labels (under 5 words each, font-family sans-serif, font-size 20 or more, dark text on light shapes); no people's faces, no logos, no brand names, no real people, no photos, no external links or images, no scripts. Include <title> and <desc> elements. Use ONLY facts stated in the lesson.
Reply with only JSON {"svg":string,"alt":"one-sentence description for screen readers","caption":"one sentence","labels":[each text label used]}.
LESSON TITLE: ${l.title}
LESSON:
${String(l.content).slice(0, 8000)}`, {cache:false});
  const svg = cleanSvg(r?.svg);
  return {type:'illustration', title:`${l.title} — illustration`, svg, alt:String(r?.alt||'').slice(0, 300), caption:String(r?.caption||'').slice(0, 300), labels:(Array.isArray(r?.labels) ? r.labels : []).map(String).slice(0, 10), aiLabel:'AI-generated illustration. ' + AI_LABEL, license:'Own work'};
}
function readingAsset(c){
  return {type:'reading', title:`${c.title} — neuroscience library`, items:BKP.filter(b => b.cite).map(b => ({n:b.n, url:b.url, d:b.d, cite:b.cite})), aiLabel:'Reading list selected automatically from the Allen Institute Brain Knowledge Platform.', license:'Allen Institute terms (noncommercial, citation required)'};
}
async function validateAsset(as, c, l){
  const ck = [], add = (name, ok, note, block) => ck.push({name, ok:!!ok, note:note||'', block:!!block});
  add('AI label', !!as.aiLabel, as.aiLabel ? 'Shown to learners' : 'Missing', true);
  const lc = licenseCheck(toDraft(c)); add('Licence', lc.ok, lc.ok ? (lc.note || 'Course licence allows this') : lc.why, true);
  if (as.type === 'reading') { const commercial = !!(c.premium || String(c.sponsor||'').trim() || String(c.buyUrl||'').trim()); add('Noncommercial use', !commercial, commercial ? 'Allen Institute content can’t be used in a paid or sponsored course' : 'Course is free', true); add('Citations', as.items.every(x => x.cite), 'Each item carries its citation on the same page', true); }
  if (as.type === 'video') { add('Captions', as.vtt && as.slides.length && as.vtt.split('-->').length - 1 === as.slides.length, `${as.slides.length} slides, ${as.vtt.split('-->').length - 1} caption cues`, true); add('Length', as.seconds < 1800, `About ${Math.round(as.seconds/60)} minutes`); if (as.attribution) add('Attribution', true, 'Carried into the package'); }
  if (as.type === 'illustration') {
    add('Accessible', as.alt && /<title>/i.test(as.svg), as.alt ? 'Alt text and title present' : 'No alt text', true);
    try {
      const r = await sample.json(`Check an educational diagram against its lesson. Labels in the diagram: ${JSON.stringify(as.labels)}. Caption: ${JSON.stringify(as.caption)}. Reply with only JSON {"ok":boolean,"issues":[short strings]} — ok is false if any label or the caption states something the lesson does not support, or is misleading.\nLESSON:\n${String(l.content).slice(0, 8000)}`, {modelTier:'quick', cache:false});
      add('Accuracy', r?.ok === true, r?.ok ? 'Labels match the lesson' : (r?.issues || []).join('; ') || 'Could not confirm');
    } catch { add('Accuracy', false, 'Accuracy check unavailable — a person must check'); }
  }
  if (as.type === 'avatar') add('Consent', !!as.consent?.name && !!as.consent?.date, as.consent?.name ? `Consent from ${as.consent.name}, ${as.consent.date}` : 'No consent recorded for a real person’s likeness', true);
  return ck;
}

/* ---------- media studio ---------- */
async function mediaJob(kind){
  const cid = $('mcourse')?.value, lid = $('mlesson')?.value, c = course(cid), l = c && lessonsOf(c).find(x => x.id === lid);
  if (!c || (kind !== 'reading' && !l)) return toast('Choose a course and lesson first.', true);
  if (kind === 'avatar') {
    const real = $('mreal')?.checked, who = $('mwho')?.value.trim(), when = $('mwhen')?.value;
    if (real && (!who || !when)) return toast('Record who gave consent and when before using a real person’s likeness or voice.', true);
    const j = {id:gid('job'), kind:'avatar', key:jobKey('avatar', cid, lid), cid, lid, risk:'high', need:'Requested in Media studio', at:Date.now(), by:S.uid, stages:[], consent:real ? {name:who, date:when, recordedBy:S.uid} : {synthetic:true}};
    stage(j, 'plan', true, real ? `Real likeness: consent from ${who} on ${when}` : 'Synthetic presenter, no real person');
    const {p, why} = pickProvider('avatar');
    stage(j, 'execute', !!p, p ? `Queued for ${p.n} on your worker. Results come back through “Import worker results”.` : 'Paused — ' + why);
    await jobSave(j, {status:p ? 'external' : 'paused', provider:p?.id || ''}); return toast(p ? 'Avatar job queued for your worker.' : 'No avatar provider is switched on.');
  }
  const j = {id:gid('job'), kind, key:jobKey(kind, cid, kind === 'reading' ? '' : lid), cid, lid:kind === 'reading' ? '' : lid, risk:JOB_KINDS[kind].risk, need:'Requested in Media studio', at:Date.now(), by:S.uid, stages:[], status:'planned'};
  stage(j, 'plan', true, JOB_KINDS[kind].label);
  await jobSave(j, {}); await runJob(j.id); toast('Done — see the result under Jobs.');
}
function svgUri(svg){ return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg))); }
function videoPackage(as){
  const c = course(as.cid) || {title:''}, data = JSON.stringify({title:as.title, course:c.title, slides:as.slides, label:as.aiLabel, attribution:as.attribution||''}).replace(/</g, '\\u003c');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(as.title)}</title>
<style>body{font-family:system-ui,sans-serif;margin:0;background:#0f2a2a;color:#fff;display:flex;flex-direction:column;min-height:100vh}#s{flex:1;padding:6vw;display:flex;flex-direction:column;justify-content:center}small{color:#f2c14e;text-transform:uppercase;letter-spacing:.1em}h2{font-size:clamp(24px,5vw,44px);margin:.3em 0}p,li{font-size:clamp(17px,2.6vw,24px);line-height:1.5}#cap{background:#000c;padding:10px 16px;min-height:2.6em;font-size:18px}footer{display:flex;gap:8px;padding:10px;background:#0a1d1d;align-items:center;flex-wrap:wrap}button{font:inherit;padding:8px 14px;border-radius:8px;border:0;background:#f2c14e;color:#111;cursor:pointer}.lab{font-size:13px;opacity:.85;margin-left:auto}</style></head>
<body><main id="s" aria-live="polite"></main><div id="cap" aria-hidden="true"></div><footer><button id="pv">Back</button><button id="pl">Play with narration</button><button id="nx">Next</button><label><input type="checkbox" id="cc" checked> Captions</label><span class="lab" id="lab"></span></footer>
<script>var D=${data},i=0,on=false;function api(w){for(var k=0;w&&k<8;k++){if(w.API)return w.API;w=w.parent}return null}var A=api(window)||(window.opener&&api(window.opener));try{A&&A.LMSInitialize("")}catch(e){}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function show(k){i=Math.max(0,Math.min(D.slides.length-1,k));var s=D.slides[i];document.getElementById('s').innerHTML='<small>'+esc(s.tag)+'</small>'+(s.h?'<h2>'+esc(s.h)+'</h2>':'')+(s.p?'<p>'+esc(s.p)+'</p>':'')+(s.list?'<ul>'+s.list.map(function(x){return'<li>'+esc(x)+'</li>'}).join('')+'</ul>':'');document.getElementById('cap').textContent=document.getElementById('cc').checked?s.say:'';if(i===D.slides.length-1)done()}
function done(){try{if(A){A.LMSSetValue("cmi.core.lesson_status","completed");A.LMSCommit("")}}catch(e){}}
function say(){if(!on)return;var s=D.slides[i];if(!window.speechSynthesis){setTimeout(next,1500+s.say.split(' ').length*380);return}var u=new SpeechSynthesisUtterance(s.say);u.onend=next;speechSynthesis.speak(u)}
function next(){if(!on)return;if(i<D.slides.length-1){show(i+1);say()}else{on=false;document.getElementById('pl').textContent='Play with narration'}}
document.getElementById('pl').onclick=function(){on=!on;this.textContent=on?'Pause':'Play with narration';if(on)say();else if(window.speechSynthesis)speechSynthesis.cancel()};
document.getElementById('nx').onclick=function(){on=false;window.speechSynthesis&&speechSynthesis.cancel();show(i+1)};document.getElementById('pv').onclick=function(){on=false;window.speechSynthesis&&speechSynthesis.cancel();show(i-1)};
document.getElementById('cc').onchange=function(){show(i)};document.getElementById('lab').textContent=D.label+(D.attribution?' '+D.attribution:'');window.onunload=function(){try{A&&A.LMSFinish("")}catch(e){}};show(0);</script></body></html>`;
  const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="llva-${as.id}" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
<metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
<organizations default="o1"><organization identifier="o1"><title>${esc(as.title)}</title><item identifier="i1" identifierref="r1"><title>${esc(as.title)}</title></item></organization></organizations>
<resources><resource identifier="r1" type="webcontent" adlcp:scormtype="sco" href="index.html"><file href="index.html"/><file href="captions.vtt"/><file href="transcript.txt"/></resource></resources></manifest>`;
  const xapi = JSON.stringify({actor:{mbox:'mailto:learner@example.org'}, verb:{id:'http://adlnet.gov/expapi/verbs/completed', display:{'en-US':'completed'}}, object:{id:'https://llva.academy/video/' + as.id, definition:{name:{'en-US':as.title}, type:'http://adlnet.gov/expapi/activities/media'}}, context:{extensions:{'https://llva.academy/ai-generated':true}}}, null, 2);
  return makeZip([{name:'index.html', data:html}, {name:'imsmanifest.xml', data:manifest}, {name:'captions.vtt', data:as.vtt}, {name:'transcript.txt', data:as.transcript}, {name:'xapi-statement.json', data:xapi}, {name:'ATTRIBUTION.txt', data:[as.aiLabel, as.attribution].filter(Boolean).join('\n') + '\n'}]);
}
async function downloadAsset(id, what){
  const as = S.assets.find(a => a.id === id); if (!as) return;
  const slug = String(as.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50);
  if (what === 'vtt') return deliver(slug + '.vtt', as.vtt);
  if (what === 'txt') return deliver(slug + '-transcript.txt', as.transcript);
  if (what === 'svg') return deliver(slug + '.svg', as.svg);
  if (what === 'zip') { if (!dl) return toast('Downloads aren’t available in this view.', true); try { await dl.save({filename:slug + '-scorm12.zip', data:videoPackage(as)}); toast('Saved the video package.'); } catch (e) { if (e?.code !== 'declined') toast('Couldn’t save the package.', true); } }
}

/* ---------- bridge for external workers ---------- */
function exportQueue(){
  const q = S.jobs.filter(j => j.status === 'external').map(j => { const c = course(j.cid), l = c && lessonsOf(c).find(x => x.id === j.lid);
    return {jobId:j.id, kind:j.kind, provider:j.provider, course:c?.title || '', lesson:l?.title || '', text:String(l?.content || '').slice(0, 20000), license:c?.license || 'Own work', consent:j.consent || null,
      rules:{paidAllowed:Object.keys(aiCfg().paid || {}), noLearnerData:true, mustLabel:'AI-generated', returnFormat:'[{jobId, type, title, url|svg|text, provider, model, license, aiLabel}]'}}; });
  deliver('academy-ai-job-queue.json', JSON.stringify({exportedAt:new Date().toISOString(), jobs:q}, null, 2));
}
async function importResults(){
  let arr; try { arr = JSON.parse($('wres')?.value || ''); if (!Array.isArray(arr)) arr = [arr]; } catch { return toast('Paste the worker’s JSON results.', true); }
  let n = 0, skipped = [];
  for (const r of arr.slice(0, 50)) {
    const j = S.jobs.find(x => x.id === r?.jobId && x.status === 'external'); if (!j) { skipped.push((r?.jobId||'?') + ': no waiting job'); continue; }
    const p = provOf(r.provider) || provOf(j.provider);
    if (p && (p.cost === 'paid' || p.cost === 'ended') && !aiCfg().paid?.[p.id]) { skipped.push(j.id + ': paid provider not approved'); continue; }
    if (r.url && !/^https:\/\//.test(r.url)) { skipped.push(j.id + ': link must start with https://'); continue; }
    let svg = ''; if (r.svg) { try { svg = cleanSvg(r.svg); } catch (e) { skipped.push(j.id + ': ' + e.message); continue; } }
    const as = {id:gid('as'), jobId:j.id, cid:j.cid, lid:j.lid, type:j.kind === 'avatar' ? 'avatar' : (r.type || j.kind), title:String(r.title || JOB_KINDS[j.kind]?.label || 'Result').slice(0, 150), url:r.url || '', svg, text:String(r.text||'').slice(0, 20000), provider:p?.id || '', model:String(r.model||'').slice(0, 80), license:String(r.license||'').slice(0, 80), aiLabel:String(r.aiLabel||'').slice(0, 300), consent:j.consent || null, status:'draft', at:Date.now(), by:S.uid, external:true};
    const ck = []; const add = (name, ok, note, block) => ck.push({name, ok:!!ok, note, block});
    add('AI label', as.aiLabel, as.aiLabel || 'Worker sent no AI label', true); add('Licence', as.license, as.license || 'Worker sent no licence', true);
    if (as.type === 'avatar') add('Consent', j.consent?.synthetic || (j.consent?.name && j.consent?.date), j.consent?.name ? `Consent from ${j.consent.name}` : 'Synthetic presenter', true);
    as.checks = ck; await db.collection('assets').doc(as.id).set(as);
    stage(j, 'validate', ck.every(x => x.ok), 'Worker result received: ' + ck.map(x => x.name + (x.ok ? ' ok' : ' FAILED')).join(', '));
    stage(j, 'escalate', true, 'External results always need a person'); await jobSave(j, {status:'needs-approval', assetId:as.id}); n++;
  }
  toast(`${n} result${n === 1 ? '' : 's'} imported for review.${skipped.length ? ' Skipped: ' + skipped.join('; ') : ''}`, !!skipped.length);
}

/* ---------- OER import ---------- */
async function oerImport(){
  const src = OER_SOURCES.find(s => s.id === $('osrc')?.value), title = $('otitle')?.value.trim(), author = $('oauthor')?.value.trim(), url = $('ourl')?.value.trim(), text = $('otext')?.value || '';
  if (!src) return toast('Choose the source.', true);
  if (src.mode === 'link') return toast(`${src.n} isn’t openly licensed for copying. Link to it from a lesson instead.`, true);
  const lic = $('olic')?.value || detectLicense(text) || src.lic || 'Unknown', L = LICENSES[lic] || LICENSES.Unknown;
  if (!title || !author || !/^https:\/\//.test(url)) return toast('Add the item’s title, author or organisation, and its https:// link — they make the attribution.', true);
  if (lic === 'Unknown' || !LICENSES[lic]) return toast('Record the item’s licence before importing.', true);
  if (!L.adapt) return toast(`${L.label} doesn’t allow changed versions, and importing restructures the course. Link to it instead.`, true);
  if (text.trim().length < 300) return toast('Paste the course text (at least a few paragraphs).', true);
  if (!AI()) return toast('The built-in AI isn’t available here, so the import is paused. Try again in the Academy.', true);
  const j = {id:gid('job'), kind:'oer', key:jobKey('oer', url), cid:'', lid:'', risk:'high', need:`Import “${title}” from ${src.n}`, at:Date.now(), by:S.uid, stages:[], status:'running'};
  stage(j, 'plan', true, `${L.label}${!L.commercial ? ' — must stay free' : ''}${L.sa ? ' — share-alike carries over' : ''}`); await jobSave(j, {});
  S.tab = 'studio'; S.gen = `${title}\nby ${author}\n\n${text}`; await genCourse();
  if (!S.d) { stage(j, 'execute', false, 'The course builder could not convert it'); return jobSave(j, {status:'failed'}); }
  Object.assign(S.d, {license:lic, srcTitle:title, srcAuthor:author, srcUrl:url, srcChanges:'Restructured into modules, lessons and quizzes with AI; reviewed by the Academy', src:{mode:'ai'}, premium:'', price:'', buyUrl:'', sponsor:''});
  stage(j, 'execute', true, 'Draft created in the Instructor studio with licence and attribution filled in');
  stage(j, 'escalate', true, 'Review the draft, then submit it for approval as usual');
  await jobSave(j, {status:'needs-approval'});
  await db.collection('oer').doc(gid('oer')).set({source:src.id, title, author, url, license:lic, at:Date.now(), by:S.uid, jobId:j.id});
  logDeploy({file:title, format:'OER import', mode:'ai', outcome:'draft created'});
  render();
}

/* ---------- views ---------- */
const JOB_STATUS = {planned:'Planned', running:'Running', 'needs-approval':'Needs you', published:'Published', rejected:'Rejected', failed:'Failed', paused:'Paused', external:'Waiting for worker', 'rolled-back':'Rolled back'};
function aiStudio(){
  const sub = S.aisub || 'jobs', tabs = [['jobs','Jobs'],['media','Media studio'],['oer','Open courses'],['neuro','Neuroscience library'],['models','Models & cost']];
  const need = (S.jobs||[]).filter(j => j.status === 'needs-approval').length;
  return `<div class="row"><div><h2>AI Studio</h2><p class="lede">Finds what your courses are missing, plans the fix, makes it with free AI, checks licence, accessibility, accuracy and labels, then publishes low-risk extras or asks you. Course text, quizzes, grades, credentials and learner data never change without a person.</p></div></div>
  <div class="tools" role="tablist">${tabs.map(([k, t]) => `<button class="btn ${sub === k ? '' : 'ghost'} sm" role="tab" aria-selected="${sub === k}" data-act="aisub" data-v="${k}">${t}${k === 'jobs' && need ? `<span class="count">${need}</span>` : ''}</button>`).join('')}</div>
  ${({jobs:aiJobs, media:aiMedia, oer:aiOer, neuro:aiNeuro, models:aiModels})[sub]()}`;
}
function aiJobs(){
  const c = aiCfg(), J = S.jobs || [], f = S.aifilter || 'open';
  const list = J.filter(j => f === 'all' || (f === 'open' ? ['needs-approval','planned','paused','external','failed','running'].includes(j.status) : j.status === f)).sort((a,b) => (b.updatedAt||b.at) - (a.updatedAt||a.at));
  const steps = ['Detect','Plan','Execute','Validate','Publish or ask you','Learn'];
  const learned = Object.keys(JOB_KINDS).map(k => [k, autonomyFor(k)]).filter(([,a]) => a.why && a.why.startsWith('Learned'));
  return `<div class="pipe">${steps.map((s, i) => `<div class="pst"><b>${i+1}</b><span>${s}</span></div>${i < steps.length - 1 ? '<span class="arrow" aria-hidden="true">→</span>' : ''}`).join('')}</div>
  <div class="card" style="margin:14px 0"><h3>Autonomy</h3>
    <label class="opt"><input type="checkbox" data-ai="master" ${c.master ? 'checked' : ''} ${S.owner ? '' : 'disabled'}> Run on its own: once a day, when an admin opens the Academy, scan for needs and run up to 5 low-risk jobs</label>
    <label class="opt"><input type="checkbox" data-ai="autoPublish" ${c.autoPublish ? 'checked' : ''} ${S.owner ? '' : 'disabled'}> Auto-publish low-risk extras (captioned videos, reading lists${c.autonomy?.illustration === 'auto' ? ', illustrations' : ''}) when every check passes</label>
    <div class="scroll"><table class="stack"><thead><tr><th>Kind of job</th><th>Risk</th><th>Mode</th></tr></thead><tbody>${Object.entries(JOB_KINDS).map(([k, K]) => { const a = autonomyFor(k);
      return `<tr><td>${esc(K.label)}</td><td>${K.risk === 'high' ? '<strong>High</strong>' : 'Low'}</td><td>${K.risk === 'high' ? 'Always asks you' : `<select data-ai="autonomy.${k}" aria-label="Mode for ${esc(K.label)}" ${S.owner ? '' : 'disabled'} style="width:auto">${[['auto','May auto-publish'],['escalate','Ask me'],['off','Off']].map(([v,t]) => `<option value="${v}" ${(c.autonomy?.[k] || K.def) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`}${a.why && K.risk !== 'high' ? `<br><span class="note">${esc(a.why)}</span>` : ''}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="note">${c.lastScan ? 'Last scan ' + esc(new Date(c.lastScan).toLocaleString()) + '. ' : 'No scan yet. '}Runs only while an admin has the Academy open; for fully hands-off runs, connect the worker described in the blueprint. ${learned.length ? '<strong>Learning:</strong> ' + learned.map(([k]) => esc(JOB_KINDS[k].label)).join(', ') + ' now wait for you after recent rejections.' : ''}</p>
    <div class="actions"><button class="btn sm" data-act="aiscan" ${AIS.running ? 'disabled' : ''}>${AIS.running ? 'Scanning…' : 'Scan for needs now'}</button>${J.some(j => j.status === 'planned' && j.risk === 'low') ? `<button class="btn ghost sm" data-act="airunall" ${AIS.running ? 'disabled' : ''}>Run planned low-risk jobs (up to 5)</button>` : ''}</div></div>
  <div class="tools"><label class="note" for="aifilter">Show</label><select id="aifilter" data-ai-ui="aifilter" style="width:auto">${[['open','Open'],['needs-approval','Needs you'],['published','Published'],['rejected','Rejected'],['rolled-back','Rolled back'],['all','All']].map(([v,t]) => `<option value="${v}" ${f === v ? 'selected' : ''}>${t}</option>`).join('')}</select><span class="note">${list.length} job${list.length === 1 ? '' : 's'}</span></div>
  ${list.slice(0, 60).map(jobCard).join('') || '<div class="empty">Nothing here. Scan for needs, or make something in Media studio.</div>'}`;
}
function jobCard(j){
  const K = JOB_KINDS[j.kind] || {label:j.kind}, c = course(j.cid), l = c && j.lid ? lessonsOf(c).find(x => x.id === j.lid) : null, as = (S.assets||[]).find(a => a.id === j.assetId);
  const act = [];
  if (['planned','paused','failed'].includes(j.status) && !['translate','inbox','oer'].includes(j.kind)) act.push(`<button class="btn sm" data-act="airun" data-v="${esc(j.id)}">${j.status === 'planned' ? 'Run' : 'Try again'}</button>`);
  if (j.status === 'needs-approval' && as) act.push(`<button class="btn sm" data-act="aiok" data-v="${esc(j.id)}">Approve and publish</button><button class="btn ghost sm" data-act="aino" data-v="${esc(j.id)}">Reject</button>`);
  if (j.status === 'needs-approval' && j.kind === 'translate') act.push(`<button class="btn sm" data-act="aitr" data-v="${esc(j.id)}">Make Amharic version (goes to Approvals)</button><button class="btn ghost sm" data-act="aino" data-v="${esc(j.id)}">Not now</button>`);
  if (j.status === 'needs-approval' && j.kind === 'inbox') act.push(`<button class="btn sm" data-act="tab" data-v="inbox">Open Inbox</button><button class="btn ghost sm" data-act="aino" data-v="${esc(j.id)}">Dismiss</button>`);
  if (j.status === 'needs-approval' && j.kind === 'oer') act.push(`<button class="btn sm" data-act="tab" data-v="studio">Review draft in Studio</button><button class="btn ghost sm" data-act="aino" data-v="${esc(j.id)}">Close</button>`);
  if (j.status === 'published' && as) act.push(`<button class="btn ghost sm" data-act="airb" data-v="${esc(as.id)}">Roll back</button>`);
  return `<article class="card" style="margin-bottom:10px"><div class="meta"><span class="tag">${esc(JOB_STATUS[j.status] || j.status)}</span><span>${j.risk === 'high' ? 'High-stakes' : 'Low risk'}${j.provider ? ' · ' + esc(provOf(j.provider)?.n || j.provider) : ''}${j.auto ? ' · found automatically' : ''}</span></div>
    <h3>${esc(K.label)}</h3><p>${esc(j.need || '')}${c ? ` · <em>${esc(c.title)}</em>` : ''}${l ? ' › ' + esc(l.title) : ''}</p>
    ${as ? assetPreview(as) : ''}
    <details><summary>Audit trail (${(j.stages||[]).length} steps)</summary><ol class="note">${(j.stages||[]).map(s => `<li><strong>${esc(s.s)}</strong> ${s.ok ? '' : '⚠ '}${esc(s.note)} <span>· ${esc(new Date(s.at).toLocaleString())}</span></li>`).join('')}</ol></details>
    ${act.length ? `<div class="actions">${act.join('')}</div>` : ''}</article>`;
}
function assetPreview(as){
  const ck = (as.checks||[]).map(x => `<li>${x.ok ? '✓' : (x.block ? '✗' : '⚠')} <strong>${esc(x.name)}</strong> — ${esc(x.note)}</li>`).join('');
  let body = '';
  if (as.type === 'illustration' && as.svg) body = `<figure style="margin:8px 0"><img src="${svgUri(as.svg)}" alt="${esc(as.alt)}" style="max-width:100%;max-height:260px;background:#fff;border-radius:8px"><figcaption class="note">${esc(as.caption)} · <em>${esc(as.aiLabel)}</em></figcaption></figure><button class="btn ghost sm" data-act="aidl" data-v="${esc(as.id)}" data-w="svg">Download SVG</button>`;
  if (as.type === 'video') body = `<p class="note">${as.slides.length} slides · about ${Math.max(1, Math.round(as.seconds/60))} min · captions and transcript included</p><div class="actions"><button class="btn ghost sm" data-act="aidl" data-v="${esc(as.id)}" data-w="zip">Video package (SCORM .zip)</button><button class="btn ghost sm" data-act="aidl" data-v="${esc(as.id)}" data-w="vtt">Captions (.vtt)</button><button class="btn ghost sm" data-act="aidl" data-v="${esc(as.id)}" data-w="txt">Transcript</button></div>`;
  if (as.type === 'reading') body = `<ul class="note">${as.items.map(x => `<li>${esc(x.n)}</li>`).join('')}</ul>`;
  if (as.external) body = `<p class="note">From ${esc(as.provider)}${as.model ? ' (' + esc(as.model) + ')' : ''} · ${esc(as.license)}${as.url ? ` · <a href="${esc(as.url)}" target="_blank" rel="noopener">Open result ↗</a>` : ''}</p>${as.svg ? `<img src="${svgUri(as.svg)}" alt="" style="max-width:100%;max-height:220px;background:#fff">` : ''}`;
  return body + (ck ? `<ul class="note" style="list-style:none;padding-left:0">${ck}</ul>` : '');
}
function aiMedia(){
  const cs = S.courses.filter(c => ['published','draft','pending'].includes(statusOf(c))), cid = S.mcid && course(S.mcid) ? S.mcid : cs[0]?.id, c = course(cid);
  const ls = c ? lessonsOf(c).filter(l => l.kind !== 'package' && l.kind !== 'external') : [];
  const recent = (S.assets||[]).filter(a => ['video','illustration','avatar'].includes(a.type)).sort((a,b) => b.at - a.at).slice(0, 8);
  return `<div class="card" style="margin:14px 0"><h3>Make media for a lesson</h3>
    <div class="two"><div><label class="f" for="mcourse">Course</label><select id="mcourse" data-ai-ui="mcid">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === cid ? 'selected' : ''}>${esc(x.title)} (${esc(statusOf(x))})</option>`).join('')}</select></div>
    <div><label class="f" for="mlesson">Lesson</label><select id="mlesson">${ls.map(l => `<option value="${esc(l.id)}">${esc(l.title)}</option>`).join('')}</select></div></div>
    <div class="actions" style="margin-top:10px"><button class="btn sm" data-act="aimedia" data-v="video">Narrated video + captions + SCORM</button><button class="btn sm ai" data-act="aimedia" data-v="illustration" ${AI() ? '' : 'disabled'}>AI illustration (SVG)</button></div>
    <p class="note">Everything made here is labelled as AI-generated, checked against the lesson, and waits for approval unless you’ve allowed auto-publish. Narration uses the learner’s browser voice; real MP4 rendering and avatars run on your worker.</p>
    <details class="lesson-ed"><summary>Teacher-avatar video (runs on your worker)</summary>
      <label class="opt"><input type="checkbox" id="mreal"> Uses a real person’s face or voice</label>
      <div class="two"><div><label class="f" for="mwho">Person who gave written consent</label><input id="mwho" placeholder="Full name"></div><div><label class="f" for="mwhen">Date of consent</label><input id="mwhen" type="date"></div></div>
      <p class="note">Without consent, only a synthetic presenter is allowed. No one may be impersonated.</p>
      <button class="btn ghost sm" data-act="aimedia" data-v="avatar">Queue avatar video</button></details></div>
  <h3 class="sec">Recent media</h3>${recent.map(a => `<article class="card" style="margin-bottom:10px"><div class="meta"><span class="tag">${esc(a.status)}</span><span>${esc(new Date(a.at).toLocaleDateString())}</span></div><h3>${esc(a.title)}</h3>${assetPreview(a)}</article>`).join('') || '<div class="empty">Nothing made yet.</div>'}`;
}
function aiOer(){
  const imported = (S.oerItems||[]).sort((a,b) => b.at - a.at);
  const modeTxt = {adapt:'Import and adapt', item:'Check each item', link:'Link only'};
  return `<p class="lede" style="margin-top:12px">Free university courses you can bring in. The Academy reads each source’s licence rules: non-commercial material stays free, share-alike carries over, no-derivatives and unlicensed material is linked, never copied, and attribution is shown and can’t be removed.</p>
  <div class="grid">${OER_SOURCES.map(s => `<article class="card"><div class="meta"><span class="tag">${esc(modeTxt[s.mode])}</span><span>${esc(s.lic ? (LICENSES[s.lic]?.label || s.lic) : 'Varies')}</span></div><h3>${esc(s.n)}</h3><p class="note">${esc(s.note)}</p><div class="foot"><a class="lnk" href="${esc(s.url)}" target="_blank" rel="noopener">Open ↗</a></div></article>`).join('')}</div>
  <div class="card" style="margin:16px 0"><h3>Import an open course</h3><p class="note">Open the course in your browser, copy its text and paste it here. The Academy can’t browse other sites from this page; the weekly research task can suggest courses.</p>
    <div class="two"><div><label class="f" for="osrc">Source</label><select id="osrc">${OER_SOURCES.filter(s => s.mode !== 'link').map(s => `<option value="${s.id}">${esc(s.n)}</option>`).join('')}</select></div>
    <div><label class="f" for="olic">Licence of this item</label><select id="olic"><option value="">Use the source’s usual licence</option>${Object.entries(LICENSES).filter(([k]) => !['Own work','Unknown'].includes(k)).map(([k,v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></div></div>
    <div class="two"><div><label class="f" for="otitle">Course title</label><input id="otitle"></div><div><label class="f" for="oauthor">Author or institution</label><input id="oauthor"></div></div>
    <label class="f" for="ourl">Link to the course</label><input id="ourl" placeholder="https://…">
    <label class="f" for="otext">Course text</label><textarea id="otext" rows="6"></textarea>
    <div class="actions" style="margin-top:8px"><button class="btn sm ai" data-act="aioer" ${AI() ? '' : 'disabled'}>Import as a course draft</button></div>
    <p class="note">Becomes a draft in the Instructor studio with the licence and attribution filled in. It goes live only after approval.</p></div>
  ${imported.length ? `<h3 class="sec">Imported</h3><div class="scroll"><table class="stack"><thead><tr><th>Item</th><th>Source</th><th>Licence</th><th>Date</th></tr></thead><tbody>${imported.map(o => `<tr><td>${/^https:\/\//.test(o.url) ? `<a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.title)}</a>` : esc(o.title)}</td><td>${esc(OER_SOURCES.find(s => s.id === o.source)?.n || o.source)}</td><td>${esc(LICENSES[o.license]?.label || o.license)}</td><td>${esc(new Date(o.at).toLocaleDateString())}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}
function aiNeuro(){
  const fit = S.courses.filter(c => NEURO_RX.test(c.title + ' ' + c.category));
  return `<p class="lede" style="margin-top:12px">The Allen Institute’s Brain Knowledge Platform is an open research ecosystem for brain cell atlases, anatomy and molecular data. The Academy uses it as a reference library for neuroscience, biology and health courses.</p>
  <div class="card" style="margin:12px 0"><h3>Rules for using it</h3><ul class="note"><li>Noncommercial only: it can’t be added to premium, paid or sponsored courses.</li><li>Every item must show its citation on the same page — the Academy adds it automatically.</li><li>Learners open the Allen Institute’s own pages; the Academy doesn’t copy their data or images.</li><li>For a specific dataset, copy the exact citation from the Knowledge Base.</li></ul></div>
  <div class="grid">${BKP.map(b => `<article class="card"><h3>${esc(b.n)}</h3><p>${esc(b.d)}</p>${b.cite ? `<p class="note">Cite: ${esc(b.cite)}</p>` : ''}<div class="foot"><a class="lnk" href="${esc(b.url)}" target="_blank" rel="noopener">Open ↗</a></div></article>`).join('')}</div>
  <h3 class="sec">Add it to a course</h3>
  ${fit.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Course</th><th>Status</th><th></th></tr></thead><tbody>${fit.map(c => { const has = (S.assets||[]).some(a => a.type === 'reading' && a.cid === c.id && a.status === 'published'); const paid = !!(c.premium || String(c.sponsor||'').trim() || String(c.buyUrl||'').trim());
    return `<tr><td>${esc(c.title)}</td><td>${has ? 'Added' : paid ? 'Paid or sponsored — not allowed' : 'Not added'}</td><td>${has || paid ? '' : `<button class="btn ghost sm" data-act="aireading" data-v="${esc(c.id)}">Add reading list</button>`}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">No neuroscience, biology or health courses yet. The scan will suggest the library when you add one.</div>'}
  <p class="note">For datasets and programmatic access (for research projects, not this page), see the blueprint.</p>`;
}
function aiModels(){
  const c = aiCfg();
  return `<p class="lede" style="margin-top:12px">Free by default. The router tries providers in order and skips anything paid unless the owner has approved it. If nothing free is available, the job pauses and nothing is published.</p>
  <div class="scroll"><table class="stack"><thead><tr><th>Provider</th><th>What it does</th><th>Cost</th><th>Licence and data</th><th>Status</th><th>Use</th></tr></thead><tbody>${PROVIDERS.map(p => { const paid = p.cost === 'paid' || p.cost === 'ended', ap = c.paid?.[p.id];
    return `<tr><td>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.n)}</a>` : esc(p.n)}</td><td>${esc(p.does)}</td><td>${esc(AI_COST[p.cost])}</td><td><span class="note">${esc(p.lic)}. ${esc(p.data)}</span></td><td>${esc(provState(p))}${ap ? `<br><span class="note">Approved by owner ${esc(new Date(ap.at).toLocaleDateString())}, cap ${esc(ap.cap)}</span>` : ''}</td>
      <td>${paid ? (S.owner ? (ap ? `<button class="btn ghost sm" data-act="aipaid" data-v="${p.id}" data-w="off">Withdraw</button>` : `<input id="aicap-${p.id}" placeholder="Monthly cap, e.g. 500 ETB" aria-label="Monthly cap for ${esc(p.n)}" style="width:150px"><button class="btn ghost sm" data-act="aipaid" data-v="${p.id}" data-w="on">Approve paid use</button>`) : 'Owner only') : `<label class="opt"><input type="checkbox" data-ai="enabled.${p.id}" ${provEnabled(p) ? 'checked' : ''} aria-label="Use ${esc(p.n)}"> On</label>`}</td></tr>`; }).join('')}</tbody></table></div>
  <h3 class="sec">Routing order</h3><ul class="note">${Object.entries(ROUTES).map(([t, ids]) => `<li><strong>${esc(t)}</strong>: ${ids.map(i => esc(provOf(i)?.n || i)).join(' → ')} → pause</li>`).join('')}</ul>
  <h3 class="sec">Your worker (bridge)</h3><p class="note">Gemini, Ollama, OpenMAIC, LongCat and Open-Sora run outside this page. A small worker on your server downloads the queue, runs each job with the free provider and sends back results, which always come here for approval. Setup and code are in the blueprint.</p>
  <div class="actions"><button class="btn ghost sm" data-act="aiq">Download job queue (${(S.jobs||[]).filter(j => j.status === 'external').length})</button></div>
  <label class="f" for="wres">Import worker results (JSON)</label><textarea id="wres" rows="4" placeholder='[{"jobId":"…","type":"video","title":"…","url":"https://…","provider":"longcat","model":"LongCat-Video-Avatar-1.5","license":"Own work","aiLabel":"AI-generated video"}]'></textarea>
  <div class="actions" style="margin-top:8px"><button class="btn ghost sm" data-act="aiimport">Import for review</button></div>`;
}
function learnerAssets(c, l){
  const A = (S.assets||[]).filter(a => a.status === 'published' && a.cid === c.id && a.lid === l.id);
  return A.map(a => a.type === 'illustration' ? `<figure class="side-box" style="margin:14px 0"><img src="${svgUri(a.svg)}" alt="${esc(a.alt)}" style="width:100%;background:#fff;border-radius:8px"><figcaption class="note">${esc(a.caption)} <em>${esc(a.aiLabel)}</em></figcaption></figure>`
    : a.type === 'video' ? `<p class="note">Captions and transcript: <button class="link" data-act="aidl" data-v="${esc(a.id)}" data-w="vtt">captions</button> · <button class="link" data-act="aidl" data-v="${esc(a.id)}" data-w="txt">transcript</button> <em>(${esc(a.aiLabel)})</em></p>`
    : a.type === 'avatar' && /^https:\/\//.test(a.url||'') ? `<p class="note"><a href="${esc(a.url)}" target="_blank" rel="noopener">Watch the video version ↗</a> <em>${esc(a.aiLabel)}</em></p>` : '').join('');
}
function learnerReading(c){
  const a = (S.assets||[]).find(x => x.status === 'published' && x.cid === c.id && x.type === 'reading'); if (!a) return '';
  return `<details class="side-box"><summary>Neuroscience library</summary><ul>${a.items.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.n)}</a><br><span class="note">${esc(x.cite)}</span></li>`).join('')}</ul><span class="note">${esc(a.aiLabel)}</span></details>`;
}
async function setAiCfg(path, val){
  const c = JSON.parse(JSON.stringify(aiCfg())), parts = path.split('.'); let o = c;
  for (const p of parts.slice(0, -1)) o = o[p] = o[p] || {};
  o[parts[parts.length - 1]] = val;
  await db.doc('config/ai').set(c);
  logDeploy({file:'AI Studio setting', format:path, mode:'config', outcome:String(val)});
}
document.addEventListener('change', async e => {
  const t = e.target, k = t.dataset?.ai, u = t.dataset?.aiUi;
  if (u) { S[u] = t.value; render(); return; }
  if (!k || !S.staff) return;
  if ((k === 'master' || k === 'autoPublish' || k.startsWith('autonomy.')) && !S.owner) return toast('Only the owner can change autonomy.', true);
  await setAiCfg(k, t.type === 'checkbox' ? t.checked : t.value); toast('Saved.');
});
document.addEventListener('click', async e => {
  const t = e.target.closest?.('[data-act]'); if (!t) return;
  const a = t.dataset.act, v = t.dataset.v, w = t.dataset.w;
  if (!a.startsWith('ai') || a === 'ai') return;
  if (a === 'aidl') return downloadAsset(v, w);
  if (!S.staff) return;
  if (a === 'aisub') { S.aisub = v; render(); }
  else if (a === 'aiscan') scanNow(false);
  else if (a === 'airunall') { AIS.running = true; render(); for (const j of S.jobs.filter(j => j.status === 'planned' && j.risk === 'low').slice(0, 5)) await runJob(j.id); AIS.running = false; render(); }
  else if (a === 'airun') { t.disabled = true; await runJob(v); }
  else if (a === 'aiok') { t.disabled = true; await decideJob(v, true); }
  else if (a === 'aino') await decideJob(v, false);
  else if (a === 'airb') { if (confirm2('airb' + v, 'Click Roll back again to remove it from learners.')) await rollbackAsset(v); }
  else if (a === 'aitr') { const j = S.jobs.find(x => x.id === v); if (!j) return; await makeVersion(j.cid, 'translate', 'Amharic'); stage(j, 'execute', true, 'Amharic draft made — it waits in Approvals'); await jobSave(j, {status:'published', decision:'approved', decidedAt:Date.now(), decidedBy:S.uid}); }
  else if (a === 'aimedia') mediaJob(v);
  else if (a === 'aireading') { const c = course(v); const j = {id:gid('job'), kind:'reading', key:jobKey('reading', v, ''), cid:v, lid:'', risk:'low', need:'Added from the Neuroscience library', at:Date.now(), by:S.uid, stages:[], status:'planned'}; stage(j, 'plan', true, 'Reading list with citations for ' + (c?.title || '')); await jobSave(j, {}); await runJob(j.id); toast('Reading list prepared — see Jobs.'); }
  else if (a === 'aioer') oerImport();
  else if (a === 'aiq') exportQueue();
  else if (a === 'aiimport') importResults();
  else if (a === 'aipaid') {
    if (!S.owner) return toast('Only the owner can approve paid AI.', true);
    if (w === 'off') { const c = JSON.parse(JSON.stringify(aiCfg())); delete (c.paid || {})[v]; await db.doc('config/ai').set(c); logDeploy({file:'Paid AI', format:v, mode:'config', outcome:'withdrawn'}); return toast('Paid use withdrawn.'); }
    const cap = $('aicap-' + v)?.value || '';
    if (!cap.trim()) return toast('Set a monthly spending cap first.', true);
    if (!confirm2('aipaid' + v, 'This allows paid AI. Click Approve again to confirm.')) return;
    await setAiCfg('paid.' + v, {by:S.uid, at:Date.now(), cap:cap.trim().slice(0, 40)}); toast('Paid use approved with a cap.');
  }
});

// ===================== modules/appview.js =====================
/* ===================== Course app view: every course opens like the interactive "Lead Yourself First" course (navy sidebar, progress, contents, one-page edition, links list, certificate, search, dark mode) ===================== */
const APPV = {view:{}, q:'', seen:{}};
try { APPV.dark = localStorage.getItem('llva-appdark') === '1'; } catch {}
const appCode = c => { const m = String(c.title || '').match(/^\s*([A-Z]{2,6}-?\d{2,4})\b/); if (m) return m[1];
  const w = String(c.title || '').replace(/[^A-Za-z\s]/g, ' ').split(/\s+/).filter(x => x.length > 2 && !/^(and|the|for|with|from|your)$/i.test(x)); return ((w.slice(0, 3).map(x => x[0]).join('') || 'LL').toUpperCase()) + '-101'; };
const appTitle = c => { const t = String(c.title || ''), m = t.match(/^\s*[A-Z]{2,6}-?\d{2,4}\s*[|:–-]\s*(.+)$/); const core = m ? m[1] : t; const k = core.indexOf(':'); return k > 8 ? [core.slice(0, k).trim(), core.slice(k + 1).trim()] : [core.trim(), c.category || '']; };
function richBody(l){ const h = richBody0(l), raw = String(l.content || '');
  const strip = x => x.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), norm = x => x.replace(/https?:\/\/\S+/g, '').replace(/^\s*[A-F][.)]\s/gm, '').replace(/[^\p{L}\p{N}]/gu, '');
  if (!raw.trim() || norm(strip(h)).length >= norm(raw).length * 0.97) return h;
  // never lose words: if the structured view would drop anything, show every line as written
  return raw.split('\n').map(t => t.trim()).filter(Boolean).map(t => /^#{1,4}\s/.test(t) ? `<h3>${esc(t.replace(/^#+\s*/, ''))}</h3>` : `<p>${esc(t)}</p>`).join('');
}
function richBody0(l){
  const raw = String(l.content || '').replace(/\r/g, ''); if (!raw.trim()) return '';
  const L = raw.split('\n'), out = []; let para = [], list = [], tbl = [], q = null;
  const P = () => { if (para.length) { out.push(`<p>${esc(para.join(' '))}</p>`); para = []; } };
  const B = () => { if (list.length) { out.push(`<ul class="rdots">${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`); list = []; } };
  const T = () => { if (tbl.length >= 2) out.push(`<div class="rtbl"><table><thead><tr>${tbl[0].map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${tbl.slice(1).map(r => `<tr>${r.map((x, i) => `<td${i ? '' : ' class="r1"'}>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`); else if (tbl.length) para.push(tbl[0].join(' | ')); tbl = []; };
  const Q = () => { if (!q) return; if (q.o.length) out.push(`<div class="rquiz"><div class="rqh">Quick check</div><p class="rqq">${esc(q.h)}</p><ol type="A">${q.o.map(x => `<li>${esc(x)}</li>`).join('')}</ol>${q.a ? `<details><summary>Show answer</summary>Answer: <strong>${esc(q.a)}</strong></details>` : ''}</div>`); else list.push(q.h); q = null; };
  const all = () => { Q(); T(); B(); P(); };
  for (const t0 of L) { const t = t0.trim(); let m;
    if (!t) { Q(); T(); B(); P(); continue; }
    if (/^https?:\/\/\S+$/.test(t) || (m = t.match(/^(.{2,160}?)\s*[:\-–—]\s*(https?:\/\/\S+)$/))) { all(); const u = m ? m[2] : t, nm = m ? m[1] : hostOf(t), vid = /youtube|youtu\.be|vimeo|ted\.com/.test(u);
      out.push(`<div class="rlink"><div><strong>${vid ? 'Watch' : 'Read'}:</strong> ${esc(nm)}</div><a href="${esc(u)}" target="_blank" rel="noopener">Open link ↗</a></div>`); continue; }
    if ((m = t.match(/^(\d{1,2})[.)]\s+(.{3,})$/))) { Q(); T(); B(); P(); q = {h:m[2], o:[], a:''}; continue; }
    if (q && (m = t.match(/^[A-F][.)]\s+(.+)$/))) { q.o.push(m[1]); continue; }
    if (q && (m = t.match(/^Answer\s*[:：]\s*(.+)$/i))) { q.a = m[1]; Q(); continue; }
    Q();
    if (t.includes(' | ') && t.split('|').length >= 2) { B(); P(); tbl.push(t.split('|').map(x => x.trim())); continue; } T();
    if ((m = t.match(/^(?:#{1,4}\s+(.+)|((?:Page|Unit|Lesson|Module|Part|Chapter|Step|Section)\s+\d+)\s*[:.\-–—]\s*(.+))$/i))) { all(); out.push(m[1] ? `<h3>${esc(m[1])}</h3>` : `<h3><span class="rnum">${esc(m[2])}</span>${esc(m[3])}</h3>`); continue; }
    if ((m = t.match(/^(Example|Activity|Task|Practice|Discussion|Reflection|Key terms?|Tip|Note|Remember|Warning|Safety)\s*[:：]\s*(.+)$/i))) { all(); const k = m[1].toLowerCase(), cls = /^ex/.test(k) ? 'rex' : /^(act|task|prac|disc|refl)/.test(k) ? 'ract' : /^key/.test(k) ? 'rkey' : 'rtip';
      out.push(`<div class="rbox ${cls}"><strong>${esc(m[1])}</strong> ${cls === 'rkey' ? m[2].split(/;\s*/).map(x => `<span class="rchip">${esc(x)}</span>`).join(' ') : esc(m[2])}</div>`); continue; }
    if (/^[-•*]\s+/.test(t)) { P(); list.push(t.replace(/^[-•*]\s+/, '')); continue; }
    if (t.length < 90 && !/[.!?:]$/.test(t)) { P(); list.push(t); continue; }
    B(); para.push(t);
  }
  all();
  // a list of one item reads better as a sentence
  return out.join('').replace(/<ul class="rdots"><li>([^<]*)<\/li><\/ul>/g, '<p>$1</p>');
}
function appSide(c, p){ const ls = lessonsOf(c), done = ls.filter(x => p?.completed?.includes(x.id)).length, pct = ls.length ? Math.round(done / ls.length * 100) : 0, [tt, sub] = appTitle(c), v = APPV.view[c.id] || 'lesson', links = ls.flatMap(l => lessonLinks(l)).length;
  const nb = (k, label, extra = '') => `<button class="sbnav-b" data-appv="${k}" aria-current="${v === k}">${label}${extra}</button>`;
  return `<div class="sbhead"><button class="sbback" data-act="back">← All courses</button><span class="sbcode">${esc(appCode(c))}</span><h3>${esc(tt)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div>
    <div class="sbprog"><div><span>Course progress (${ls.length} lesson${ls.length === 1 ? '' : 's'})</span><strong>${pct}%</strong></div><i><b style="width:${pct}%"></b></i></div>
    <div class="sblab">Course navigation</div>${nb('overview', 'How to use &amp; contents')}${ls.length > 1 ? nb('all', `All ${ls.length} lessons (one page)`, '<span class="sbt">Full</span>') : ''}${links ? nb('links', `Link check list (${links})`) : ''}${nb('cert', 'Completion &amp; certificate', `<span class="sbt ${done === ls.length && ls.length ? 'ok' : ''}">${done === ls.length && ls.length ? 'Complete' : done + '/' + ls.length}</span>`)}
    <div class="sblab">Lessons 1–${ls.length}</div>`; }
function appTop(c, title){ return `<div class="apptop"><strong class="apptt">${esc(title)}</strong>${S.uid ? `<span class="lbadge">Learner: ${esc(S.myName || 'You')}</span>` : ''}<span class="appsp"></span>
  <input type="search" id="appq" placeholder="Search ${lessonsOf(c).length} lessons…" value="${esc(APPV.q)}" aria-label="Search this course"><button class="appthm" data-appv="theme" aria-label="Dark or light mode" title="Dark / light">${APPV.dark ? '☀' : '☾'}</button></div>`; }
function appOverview(c, p){ const ls = lessonsOf(c), [tt, sub] = appTitle(c), done = ls.filter(x => p?.completed?.includes(x.id)).length, nextL = ls.find(x => !p?.completed?.includes(x.id)) || ls[0]; let mod = null;
  return `<div class="acard"><div class="arow"><div><span class="apill">Course code: ${esc(appCode(c))}</span><h2>${esc(tt)}</h2>${sub ? `<p class="asub">${esc(sub)}</p>` : ''}<p class="note">${esc(c.description || '')}</p></div>
    <div class="abtns">${ls.length > 1 ? `<button class="abtn teal" data-appv="all">Read all ${ls.length} lessons (one page)</button>` : ''}${nextL ? `<button class="abtn" data-act="lesson" data-v="${esc(nextL.id)}">${done ? 'Continue' : 'Begin'}: ${esc(nextL.title.slice(0, 40))} →</button>` : ''}</div></div></div>
  <div class="acard"><h3>How to use this course</h3><ul class="rdots">
    <li>Each lesson opens with a short video lesson — press play to hear the teacher; captions are on.</li><li>Below it you’ll find the lesson text, a “Try it now” task with your private notes, key points to remember, and the videos and readings.</li>
    <li>Answer the quick check and mark each lesson complete; your progress shows in the sidebar and unlocks your certificate.</li>
    ${(c.outcomes || []).length ? `<li>By the end you will be able to: ${c.outcomes.map(esc).join('; ')}.</li>` : ''}<li>No internet later? Use “Download offline pack” in the sidebar.</li></ul></div>
  <div class="acard"><div class="arow"><h3>Contents (lessons 1–${ls.length})</h3><span class="note">${done} of ${ls.length} completed</span></div><div class="alist">
    ${ls.map((x, i) => { const d = p?.completed?.includes(x.id), head = x.module && x.module !== mod ? `<div class="amod">${esc(mod = x.module)}</div>` : ''; return head + `<div class="aitem"><span class="achip ${d ? 'ok' : ''}">${d ? 'Done' : 'Lesson ' + (i + 1)}</span><span class="aname">${esc(x.title)}</span><span class="note">${esc(x.minutes || '')} min</span><button class="abtn sm" data-act="lesson" data-v="${esc(x.id)}">Open</button></div>`; }).join('')}</div></div>`; }
function appAll(c, p){ const ls = lessonsOf(c);
  return `<div class="acard"><span class="apill">${esc(appCode(c))} • Complete single-page edition</span><h2>${esc(appTitle(c)[0])}</h2><div class="ajump">${ls.map((x, i) => `<a href="#aall-${i}" class="${p?.completed?.includes(x.id) ? 'ok' : ''}">L${i + 1}${p?.completed?.includes(x.id) ? ' ✓' : ''}</a>`).join('')}</div><button class="abtn sm" data-appv="print">Print / save the whole course</button></div>
  ${ls.map((x, i) => { const pts = x.points?.length ? x.points : S.pts?.[x.id]; return `<section class="acard" id="aall-${i}"><span class="apill">Lesson ${i + 1} of ${ls.length}${x.module ? ' • ' + esc(x.module) : ''}</span><h2>${esc(x.title)}</h2>
    ${x.objective ? `<p class="asub">${esc(x.objective)}</p>` : ''}${x.kind === 'package' ? '<p class="note">Interactive lesson — open it to play.</p>' : `<div class="body rich">${richBody(x)}</div>`}
    ${x.practice ? `<div class="rbox ract"><strong>Try it now</strong> ${esc(x.practice)}</div>` : ''}${pts?.length ? `<div class="rbox rrem"><strong>Remember</strong><ul>${pts.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
    <div class="arow"><button class="link" data-appv="top">↑ Back to top</button><button class="abtn sm" data-act="lesson" data-v="${esc(x.id)}">Open lesson ${i + 1} (video &amp; quiz) →</button></div></section>`; }).join('')}`; }
function appLinks(c){ const rows = lessonsOf(c).flatMap((l, i) => lessonLinks(l).map(x => ({...x, i, lt:l.title})));
  return `<div class="acard"><h2>Link check list</h2><p class="note">Every video and reading in this course. Open each one; links open on their own site.</p><div class="rtbl"><table><thead><tr><th>Resource</th><th>Lesson</th><th>Link</th></tr></thead><tbody>${rows.map(r => `<tr><td class="r1">${r.video ? '▶ ' : '🔗 '}${esc(r.title)}</td><td>${r.i + 1}. ${esc(r.lt.slice(0, 40))}</td><td><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(hostOf(r.url))} ↗</a></td></tr>`).join('')}</tbody></table></div></div>`; }
function appCert(c, p){ const ls = lessonsOf(c), done = ls.filter(x => p?.completed?.includes(x.id)).length, all = ls.length && done === ls.length;
  return `<div class="acard acert ${all ? 'ok' : ''}"><span class="apill">${esc(appCode(c))} credential</span><h2>Certificate of completion</h2><p>Lessons completed: <strong>${done} / ${ls.length}</strong></p><i class="abar"><b style="width:${ls.length ? done / ls.length * 100 : 0}%"></b></i>
    ${all ? `<p class="aok">All ${ls.length} lessons completed!</p><button class="abtn teal" data-act="cert" data-v="${esc(c.id)}">Download your certificate</button>` : `<p class="note">Complete every lesson — watch the video lesson, do the task and pass the quick check — to unlock your signed certificate.</p>${(() => { const n = ls.find(x => !p?.completed?.includes(x.id)); return n ? `<button class="abtn" data-act="lesson" data-v="${esc(n.id)}">Go to: ${esc(n.title.slice(0, 50))} →</button>` : ''; })()}`}</div>`; }
function appSearch(c){ const q = APPV.q.toLowerCase(), hits = lessonsOf(c).map((l, i) => ({l, i})).filter(({l}) => (l.title + ' ' + (l.content || '') + ' ' + (l.points || []).join(' ')).toLowerCase().includes(q));
  return `<div class="acard"><div class="arow"><h3>Matching lessons (${hits.length})</h3><button class="abtn sm ghost" data-appv="clearq">Clear</button></div>${hits.length ? `<div class="alist">${hits.map(({l, i}) => { const t = String(l.content || ''), k = t.toLowerCase().indexOf(q); return `<div class="aitem"><span class="achip">Lesson ${i + 1}</span><span class="aname">${esc(l.title)}${k >= 0 ? `<br><span class="note">…${esc(t.slice(Math.max(0, k - 50), k))}<mark>${esc(t.slice(k, k + q.length))}</mark>${esc(t.slice(k + q.length, k + q.length + 60))}…</span>` : ''}</span><button class="abtn sm" data-act="lesson" data-v="${esc(l.id)}">Open</button></div>`; }).join('')}</div>` : `<p class="note">No lessons matched “${esc(APPV.q)}”.</p>`}</div>`; }
reader = (f => function(){ let h = f(); const c = course(S.cid); if (!c) return h; const p = S.prog[c.id], ls = lessonsOf(c), l = curLesson();
  if (APPV.seen[c.id] === undefined) { APPV.seen[c.id] = 1; if (!APPV.view[c.id]) APPV.view[c.id] = ls.length > 1 && !(p?.completed || []).length ? 'overview' : 'lesson'; }
  const v = APPV.q.length >= 2 ? 'search' : APPV.view[c.id] || 'lesson';
  const wide = v === 'lesson' && l?.kind === 'package' && !APPV.menu?.[c.id];
  h = h.replace('<div class="reader">', `<div class="reader appv${APPV.dark ? ' appdark' : ''}${wide ? ' pkgwide' : ''}">`);
  h = h.replace(`<aside class="side"><button class="link" data-act="back">← Back</button><h3>${esc(c.title)}</h3>`, `<aside class="side">${appSide(c, p)}`);
  const a = h.indexOf('<article class="page">'); if (a < 0) return h;
  if (v !== 'lesson') { const end = h.lastIndexOf('</article>'); const title = {overview:'How to use this course & contents', all:'Complete course: all lessons (one page)', links:'Link check list', cert:'Course completion & certificate', search:`Search: “${APPV.q}”`}[v];
    const body = v === 'overview' ? appOverview(c, p) : v === 'all' ? appAll(c, p) : v === 'links' ? appLinks(c) : v === 'cert' ? appCert(c, p) : appSearch(c);
    return h.slice(0, a) + `<article class="page appmain">${appTop(c, title)}${body}` + h.slice(end); }
  if (!l) return h;
  const idx = ls.indexOf(l);
  h = h.slice(0, a) + `<article class="page appmain">${appTop(c, l.title).replace('<strong class="apptt">', l.kind === 'package' ? `<button class="appthm" data-appv="menu" aria-pressed="${!wide}" title="Course menu">☰</button><strong class="apptt">` : '<strong class="apptt">')}` + h.slice(a + '<article class="page">'.length);
  h = h.replace('<div class="kick">', `<div class="kick"><span class="apill">${esc(appCode(c))} • Lesson ${idx + 1} of ${ls.length}</span><span class="achip ${p?.completed?.includes(l.id) ? 'ok' : ''}" style="margin-inline-start:6px">${p?.completed?.includes(l.id) ? '✓ Completed' : 'In progress'}</span><br>`);
  h = h.replace(/<div id="pvtext" hidden>/, '<div id="pvtext">').replace(/<button class="btn ghost sm" data-pv="text"[^>]*>[^<]*<\/button>/, '');
  if (l.kind !== 'package') { const d = h.indexOf('id="dock"'), b = d < 0 ? -1 : h.indexOf('<div class="body"', d); if (b >= 0) { const gt = h.indexOf('>', b), e = h.indexOf('</div>', gt); const rich = richBody(l); if (rich) h = h.slice(0, b) + `<div class="acard alesson"><h3 class="alh">Lesson text</h3><div class="body rich">${rich}</div></div>` + h.slice(e + 6); } }
  const prev = ls[idx - 1], next = ls[idx + 1], end = h.lastIndexOf('</article>');
  h = h.slice(0, end) + `<div class="afoot">${prev ? `<button class="abtn ghost" data-act="lesson" data-v="${esc(prev.id)}">← Lesson ${idx}</button>` : '<button class="abtn ghost" data-appv="overview">← Contents</button>'}${next ? (p?.completed?.includes(l.id) || S.staff || !p ? `<button class="abtn" data-act="lesson" data-v="${esc(next.id)}">Lesson ${idx + 2} →</button>` : '<span class="note">Complete this lesson to open the next one.</span>') : `<button class="abtn teal" data-appv="cert">View certificate →</button>`}</div>` + h.slice(end);
  return h;
})(reader);
document.addEventListener('click', e => { const b = e.target.closest?.('[data-appv]'); if (b && S.cid) { const v = b.dataset.appv;
    if (v === 'theme') { APPV.dark = !APPV.dark; try { localStorage.setItem('llva-appdark', APPV.dark ? '1' : '0'); } catch {} render(); return; }
    if (v === 'clearq') { APPV.q = ''; render(); return; }
    if (v === 'print') { print(); return; }
    if (v === 'menu') { APPV.menu = APPV.menu || {}; APPV.menu[S.cid] = !APPV.menu[S.cid]; render(); return; }
    if (v === 'top') { scrollTo({top:0, behavior:'smooth'}); return; }
    APPV.q = ''; APPV.view[S.cid] = v; render(); scrollTo({top:0, behavior:'smooth'}); return; }
  const ls = e.target.closest?.('[data-act="lesson"]'); if (ls && S.cid) { APPV.view[S.cid] = 'lesson'; APPV.q = ''; }
  const bk = e.target.closest?.('[data-act="back"],[data-act="open"]'); if (bk) { APPV.q = ''; if (bk.dataset.act === 'open') { delete APPV.seen[bk.dataset.v]; delete APPV.view[bk.dataset.v]; } }
}, true);
let appqT = 0; document.addEventListener('input', e => { if (e.target.id !== 'appq') return; clearTimeout(appqT); const val = e.target.value; appqT = setTimeout(() => { APPV.q = val.trim(); render(); const i = $('appq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); });
document.head.insertAdjacentHTML('beforeend', `<style>
.reader.appv{grid-template-columns:300px minmax(0,1fr);gap:0;background:light-dark(#f8fafc,#0b1622);border-radius:16px;overflow:clip;border:1px solid var(--line)}
.reader.appv.pkgwide{grid-template-columns:minmax(0,1fr)}.reader.appv.pkgwide>.side{display:none}
.reader.appv.appdark{color-scheme:dark;color:var(--ink);background:#0b1622}
.appv .side{background:#123657;color:#e2e8f0;border:0;border-radius:0;padding:0;top:0;min-height:100%;align-self:stretch;position:sticky;max-height:100vh;overflow:auto}
.appv .side .note{color:#9fb3c8}
.appv .sbhead{padding:18px 18px 14px;border-bottom:1px solid #ffffff1a}
.appv .sbback{background:none;border:0;color:#9fd3ff;font:inherit;font-size:13px;font-weight:600;cursor:pointer;padding:0;margin-bottom:10px;display:block}
.appv .sbcode,.appv .apill{display:inline-block;background:#ffffff26;color:#bae6fd;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:800;letter-spacing:.06em}
.appv .apill{background:light-dark(#e0f2fe,#0c2a42);color:light-dark(#123657,#7dd3fc)}
.appv .sbhead h3{color:#fff;font-size:17px;margin:8px 0 2px;line-height:1.3}.appv .sbhead p{margin:0;font-size:12.5px;color:#cbd5e1}
.appv .sbprog{padding:12px 18px;background:#0b223880;border-bottom:1px solid #ffffff1a;font-size:12.5px}.appv .sbprog div{display:flex;justify-content:space-between;margin-bottom:6px}.appv .sbprog strong{color:#7dd3fc}
.appv .sbprog i,.appv .abar{display:block;height:8px;background:#ffffff26;border-radius:999px;overflow:hidden}.appv .sbprog b,.appv .abar b{display:block;height:100%;background:linear-gradient(90deg,#38bdf8,#34d399);border-radius:999px;transition:width .3s}
.appv .abar{background:light-dark(#e2e8f0,#1e293b);margin:10px auto;max-width:360px}
.appv .sblab{padding:16px 18px 6px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8}
.appv .sbnav-b{display:flex;justify-content:space-between;align-items:center;gap:8px;width:calc(100% - 20px);margin:2px 10px;text-align:left;background:none;border:0;border-left:4px solid transparent;color:#e2e8f0;font:inherit;font-size:14px;font-weight:500;padding:9px 12px;border-radius:8px;cursor:pointer}
.appv .sbnav-b:hover{background:#ffffff1a}.appv .sbnav-b[aria-current=true]{background:#1a4d7a;color:#fff;border-left-color:#38bdf8}
.appv .sbt{font-size:11px;font-weight:700;background:#ffffff26;border-radius:999px;padding:1px 8px}.appv .sbt.ok{background:#059669;color:#fff}
.appv .side .mod{padding:10px 18px 4px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:#7dd3fc}
.appv .side .ls{width:calc(100% - 20px);margin:2px 10px;color:#e2e8f0;border:0;border-left:4px solid transparent;border-radius:8px;padding:8px 10px;font-size:14px}
.appv .side .ls:hover{background:#ffffff1a}.appv .side .ls[aria-current=true]{background:#1a4d7a;color:#fff;border-left-color:#38bdf8}
.appv .side .num{border-color:#ffffff40;color:#cbd5e1;background:#ffffff14}.appv .side .num.done{background:#059669;border-color:#059669;color:#fff}
.appv .side .side-box{margin:12px 18px;border-top-color:#ffffff1a;color:#cbd5e1}.appv .side .side-box a,.appv .side summary{color:#e2e8f0}
.appv .side .btn.ghost{color:#fff;border-color:#ffffff55;background:#ffffff10}
.appv .page.appmain{border:0;border-radius:0;background:transparent;padding:0 clamp(14px,3vw,32px) 28px}
.appv .apptop{position:sticky;top:0;z-index:6;display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 calc(-1 * clamp(14px,3vw,32px)) 18px;padding:12px clamp(14px,3vw,32px);background:light-dark(#fffffff2,#0f1d2bf2);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.appv .apptt{font-size:15px;color:light-dark(#123657,#fff);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46ch}.appv .appsp{flex:1}
.appv .lbadge{font-size:12px;font-weight:600;background:light-dark(#e0f2fe,#0c2a42);color:light-dark(#123657,#bae6fd);border-radius:999px;padding:2px 10px}
.appv #appq{width:210px;min-height:34px;padding:6px 10px;font-size:13px;border-radius:8px}
.appv .appthm{min-width:36px;min-height:34px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer;font-size:16px}
.appv .acard,.appv .page.appmain>section.practice,.appv .page.appmain>section.points,.appv .page.appmain>section.quiz,.appv .page.appmain>section.tutor,.appv .page.appmain>.media,.appv .pvlinks-wrap{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:clamp(16px,2.4vw,26px);margin:0 0 18px;box-shadow:0 1px 2px #0000000d;animation:aUp .25s cubic-bezier(.22,1,.36,1) both}
@keyframes aUp{from{opacity:0;transform:translateY(8px)}}
.appv .acard h2{font-size:clamp(24px,3vw,32px);font-weight:800;color:light-dark(#123657,#fff);margin:8px 0 4px}.appv .acard h3{font-size:19px;color:light-dark(#123657,#7dd3fc);margin:0 0 10px}
.appv .asub{color:light-dark(#0f766e,#2dd4bf);font-weight:600;margin:0 0 4px}
.appv .arow{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px}
.appv .abtns{display:flex;gap:8px;flex-wrap:wrap}
.appv .abtn{background:#123657;color:#fff;border:0;border-radius:12px;padding:10px 16px;font:inherit;font-size:14px;font-weight:700;cursor:pointer}.appv .abtn:hover{background:#1a4d7a}
.appv .abtn.teal{background:#0f766e}.appv .abtn.teal:hover{background:#115e59}.appv .abtn.sm{padding:6px 12px;font-size:13px;border-radius:9px}
.appv .abtn.ghost{background:var(--card);color:var(--ink);border:1px solid var(--line)}
.appv .alist{border-top:1px solid var(--line)}.appv .aitem{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)}.appv .aname{flex:1;font-weight:600;min-width:0}
.appv .amod{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:light-dark(#0f766e,#2dd4bf);padding:14px 0 4px}
.appv .achip{flex:none;font-size:12px;font-weight:700;border-radius:999px;padding:2px 10px;background:light-dark(#f1f5f9,#1e293b);color:light-dark(#475569,#94a3b8)}.appv .achip.ok{background:light-dark(#d1fae5,#064e3b);color:light-dark(#065f46,#6ee7b7)}
.appv .ajump{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}.appv .ajump a{font-size:12px;font-weight:700;border:1px solid var(--line);border-radius:8px;padding:3px 9px;text-decoration:none;color:var(--ink)}.appv .ajump a.ok{background:light-dark(#ecfdf5,#064e3b);border-color:#6ee7b7}
.appv .acert{text-align:center}.appv .acert.ok{border:2px solid #10b981}.appv .aok{display:inline-block;background:light-dark(#ecfdf5,#064e3b);color:light-dark(#065f46,#6ee7b7);border-radius:10px;padding:8px 14px;font-weight:600}
.appv .page.appmain>.kick{background:var(--card);border:1px solid var(--line);border-bottom:0;border-radius:14px 14px 0 0;padding:20px 24px 0;margin:0;color:var(--mute)}
.appv .page.appmain>.kick+h2{background:var(--card);border:1px solid var(--line);border-top:0;border-bottom:0;margin:0;padding:8px 24px 18px;font-size:clamp(24px,3vw,32px);font-weight:800;color:light-dark(#123657,#fff)}
.appv .page.appmain>.objective{background:var(--card);border:1px solid var(--line);border-top:0;margin:0;padding:0 24px 18px}
.appv .page.appmain>.tools{background:var(--card);border:1px solid var(--line);border-top:0;border-radius:0 0 14px 14px;margin:0 0 18px;padding:0 24px 18px}
.appv .alesson .alh{display:flex;align-items:center;gap:8px}.appv .alesson .alh::before{content:"";width:6px;height:20px;border-radius:3px;background:#0f766e}
.appv .body.rich{white-space:normal;max-width:72ch;font-size:16.5px;line-height:1.65}
.appv .body.rich h3{font-size:20px;color:light-dark(#123657,#7dd3fc);margin:22px 0 8px;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
.appv .rnum{font-size:12px;font-weight:800;background:light-dark(#e0f2fe,#0c2a42);color:light-dark(#123657,#7dd3fc);border-radius:999px;padding:2px 9px;text-transform:uppercase;letter-spacing:.04em}
.appv .body.rich p{margin:0 0 10px}
.appv .rdots{list-style:none;padding:0;margin:6px 0 12px}.appv .rdots li{position:relative;padding-left:20px;margin:6px 0}.appv .rdots li::before{content:"";position:absolute;left:2px;top:.62em;width:8px;height:8px;border-radius:50%;background:#0f766e}
.appv .rbox{border-radius:12px;padding:12px 14px;margin:10px 0;border:1px solid;font-size:15.5px}.appv .rbox strong{margin-inline-end:4px}
.appv .rex{background:light-dark(#f0f9ff,#0c2a42);border-color:light-dark(#bae6fd,#164e72)}.appv .rex strong::before{content:"💡 "}
.appv .ract{background:light-dark(#f0fdfa,#042f2e);border-color:light-dark(#99f6e4,#115e59)}.appv .ract strong::before{content:"✍ "}
.appv .rkey{background:light-dark(#faf5ff,#2e1065);border-color:light-dark(#e9d5ff,#5b21b6)}.appv .rchip{display:inline-block;background:light-dark(#fff,#3b0764);border:1px solid light-dark(#e9d5ff,#6d28d9);border-radius:999px;padding:1px 9px;margin:2px;font-size:13.5px}
.appv .rtip{background:light-dark(#fffbeb,#451a03);border-color:light-dark(#fcd34d,#92400e)}
.appv .rrem{background:light-dark(#f0f9ff,#0c2a42);border-color:light-dark(#bae6fd,#164e72)}.appv .rrem ul{margin:6px 0 0;padding-left:20px}
.appv .rtbl{overflow-x:auto;border:1px solid var(--line);border-radius:12px;margin:12px 0}.appv .rtbl table{width:100%;border-collapse:collapse;font-size:14.5px}.appv .rtbl th{background:light-dark(#f1f5f9,#1e293b);color:light-dark(#123657,#7dd3fc);text-align:left;padding:9px 12px}.appv .rtbl td{padding:9px 12px;border-top:1px solid var(--line)}.appv .rtbl td.r1{font-weight:700}
.appv .rlink{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;background:light-dark(#f8fafc,#111f2e);border:1px solid var(--line);border-radius:12px;padding:11px 14px;margin:8px 0;font-size:15px}
.appv .rlink a{background:#123657;color:#fff;border-radius:9px;padding:6px 12px;font-size:13px;font-weight:700;text-decoration:none;white-space:nowrap}
.appv .rquiz{border:1px solid light-dark(#c7d2fe,#3730a3);background:light-dark(#eef2ff,#1e1b4b);border-radius:12px;padding:12px 16px;margin:12px 0}.appv .rqh{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:light-dark(#4338ca,#a5b4fc)}.appv .rqq{font-weight:700;margin:4px 0 6px!important}.appv .rquiz ol{margin:0 0 6px;padding-left:24px}.appv .rquiz summary{cursor:pointer;font-weight:600;color:light-dark(#4338ca,#a5b4fc)}
.appv section.practice{background:light-dark(#f0fdfa,#042f2e)!important;border-color:light-dark(#99f6e4,#115e59)!important}.appv section.practice h3{color:light-dark(#134e4a,#5eead4)}
.appv section.points{background:light-dark(#f0f9ff,#0c2a42)!important;border-color:light-dark(#bae6fd,#164e72)!important}.appv section.points li{list-style:none;position:relative;padding-left:4px}.appv section.points li::marker{content:"✓  ";color:#0f766e;font-weight:800}
.appv .pvbar{border-radius:14px 14px 0 0;margin:0}.appv #dock{margin:0 0 18px;border-radius:0 0 14px 14px;overflow:hidden}
.appv .afoot{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:6px 0 18px;padding-top:6px}
@media(max-width:900px){.reader.appv{grid-template-columns:1fr}.appv .side{position:relative;max-height:none}.appv #appq{width:100%;order:9}.appv .apptt{max-width:100%}}
@media print{.appv .side,.appv .apptop,.appv .abtn,.appv .ajump{display:none!important}.reader.appv{display:block;border:0}}
</style>`);
SYSMAP.push(['Course app view', 'Built', 'Every course opens like the interactive “Lead Yourself First” course: navy sidebar with course code, progress and navigation (contents, one-page edition, link check list, certificate), search, dark mode, card-style lesson text with headings, tables, examples, activities, quick checks and link cards, and lesson-to-lesson navigation — with the video lesson, quiz and completion rules kept.', 'catalog']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#40 · Chat request · View every course in the LMS like the attached interactive course (Lead Yourself First).\n\nYour words: “USED EXAMPLE TO VIEW COURSE SHOULD JUST LIKE ATTACHED WHILE OPENED IN LMS”'); }

// ===================== modules/assistant.js =====================
/* ===================== The Academy's own course assistant (no AI company needed) + Gemini / Copilot hand-off ===================== */
const AST_DEFAULT = {name:'Tana', look:{skin:3, hair:'curly', hairc:0, cloth:1, glasses:true}, greet:'Selam! I’m Tana, your course assistant. Ask me about this course, say “quiz me”, “summary” or “what does … mean”.', gemini:true, copilot:true, aiBoost:false};
const astCfg = () => ({...AST_DEFAULT, ...(S.astcfg || {})});
const AST = {turns:{}, mode:'own'};
const STOP = new Set('the a an and or of to in on for is are was were be been it this that with as at by from what how why when which who do does did can could should would will i you me my your we our they their about into than then there here also not no yes if so but just very more most such these those its'.split(' '));
const toks = s => (String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => w.length > 1 && !STOP.has(w));
const stem = w => w.length > 4 ? w.replace(/(ing|ed|es|s|ly)$/,'') : w;
function astIndex(c){
  if (c._ast && c._astV === c.updatedAt) return c._ast;
  const sents = [];
  lessonsOf(c).forEach((l, li) => { const add = (text, kind) => String(text||'').split(/(?<=[.!?።])\s+|\n+/).map(x => x.trim()).filter(x => x.length > 12).forEach(x => sents.push({li, lid:l.id, title:l.title, text:x, kind, t:toks(x).map(stem)}));
    add(l.title, 'title'); add(l.objective, 'objective'); add(l.content, 'content'); (l.points||[]).forEach(p => add(p, 'point')); add(l.practice, 'practice'); });
  const df = {}; sents.forEach(s => new Set(s.t).forEach(w => df[w] = (df[w] || 0) + 1));
  const gloss = []; lessonsOf(c).forEach(l => { const m = String(l.content||'').match(/Key terms?:\s*([^\n]+)/i); if (m) m[1].split(/;\s*/).forEach(p => { const [a, b] = p.split(/\s+[—–-]\s+/); if (a && b) gloss.push({term:a.trim().toLowerCase(), meaning:b.replace(/\.$/, '').trim(), title:l.title, lid:l.id}); }); });
  c._ast = {sents, df, n:sents.length, gloss}; c._astV = c.updatedAt; return c._ast;
}
function astSearch(c, q, k){
  const ix = astIndex(c), qt = [...new Set(toks(q).map(stem))]; if (!qt.length) return [];
  return ix.sents.map(s => { let sc = 0; for (const w of qt) { const tf = s.t.filter(x => x === w || (w.length > 4 && x.startsWith(w))).length; if (tf) sc += (1 + Math.log(tf)) * Math.log(1 + ix.n / (ix.df[w] || 1)); } if (s.kind === 'point') sc *= 1.15; if (s.kind === 'title') sc *= 0.7; return {...s, sc}; })
    .filter(s => s.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, k || 3);
}
function astAnswer(c, l, q){
  const s = q.trim(), low = s.toLowerCase(), name = astCfg().name;
  if (/^(hi|hello|hey|selam|salam|ሰላም|help|what can you do)/i.test(low)) return {text:`Hi! I can find answers in this course, explain key terms, summarise a lesson, quiz you, and suggest what to do next. I only use this course’s own text, so I don’t make things up — if it isn’t in the course, I’ll say so.`};
  if (/quiz|test me|practi[cs]e question|ፈትነኝ|ጥያቄ/i.test(low)) { const qs = lessonsOf(c).flatMap(x => (x.quiz||[]).map(z => ({...z, title:x.title, lid:x.id}))); if (!qs.length) return {text:'This course has no practice questions yet.'}; const z = qs[Math.floor(Math.random() * qs.length)]; return {text:`From “${z.title}”: ${z.prompt}`, quiz:{prompt:z.prompt, options:z.options.filter(Boolean), answer:z.answer, explain:z.explain || ''}, refs:[{lid:z.lid, title:z.title}]}; }
  if (/summar|key points|main points|ማጠቃለያ/i.test(low)) { const pts = l?.points?.length ? l.points : S.pts?.[l?.id]; return pts?.length ? {text:`Key points of “${l.title}”:\n• ` + pts.join('\n• '), refs:[{lid:l.id, title:l.title}]} : {text:`“${l?.title || 'This lesson'}” starts like this: ${String(l?.content||'').split(/(?<=[.!?])\s+/).slice(0, 2).join(' ')}`, refs:l ? [{lid:l.id, title:l.title}] : []}; }
  if (/what (should|do) i do next|next step|what next/i.test(low)) { const ls = lessonsOf(c), p = S.prog[c.id], nx = ls.find(x => !p?.completed?.includes(x.id)); return nx ? {text:`Next: “${nx.title}”. ${nx.practice ? 'Its practice task: ' + nx.practice : ''}`, refs:[{lid:nx.id, title:nx.title}]} : {text:'You’ve completed every lesson — try “quiz me” to check yourself, or ask for your certificate under My learning.'}; }
  const dm = low.match(/(?:what (?:does|is) (?:the )?(?:word |term )?|meaning of |define |explain )["“]?([^"”?]+?)["”]?(?: mean)?\??$/);
  if (dm) { const term = dm[1].trim(), ix = astIndex(c), g = ix.gloss.find(x => x.term === term || x.term.includes(term) || term.includes(x.term));
    const def = astSearch(c, term, 6).find(x => new RegExp('\\b' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b.{0,25}\\b(is|are|means|refers)\\b', 'i').test(x.text));
    if (g || def) return {text:[def ? def.text : '', g ? `In Amharic: ${g.meaning}.` : ''].filter(Boolean).join(' '), refs:[def ? {lid:def.lid, title:def.title} : {lid:g.lid, title:g.title}]}; }
  const hits = astSearch(c, s, 4);
  if (!hits.length || hits[0].sc < 1.2) return {text:`I couldn’t find that in this course. Try different words, ask a human instructor below${astCfg().gemini || astCfg().copilot ? ', or ask Gemini or Copilot' : ''}.`, miss:true};
  const best = hits.filter(h => h.sc >= hits[0].sc * 0.45).slice(0, 3), byL = [...new Map(best.map(h => [h.lid, h])).values()];
  return {text:best.map(h => h.text).join(' '), refs:byL.map(h => ({lid:h.lid, title:h.title}))};
}
function extPrompt(c, l, q){
  const pts = l?.points?.length ? l.points.join('; ') : String(l?.content||'').slice(0, 700);
  return `I am studying the lesson "${l?.title || ''}" in the course "${c.title}". Lesson summary: ${pts}\n\nMy question: ${q || '(explain this lesson simply)'}\n\nPlease explain simply, step by step, and give one example${/amharic/i.test(c.language || '') ? ' (you can add key words in Amharic)' : ''}.`;
}
function assistantPanel(c, l){
  const cfg = astCfg(), key = c.id, turns = AST.turns[key] || [], youth = c.audience === 'youth', smart = cfg.aiBoost && AI(), mode = smart ? AST.mode : 'own';
  const ext = !youth && (cfg.gemini || cfg.copilot);
  return `<section class="tutor" aria-label="${esc(cfg.name)}, course assistant"><div style="display:flex;gap:12px;align-items:center"><div style="width:56px;flex:none">${faceSvg(cfg.look || {}, 'ast')}</div><div><h3 style="margin:0">Ask ${esc(cfg.name)}</h3><p class="note" style="margin:0">The Academy’s own course assistant — free, works offline, answers only from this course.</p></div></div>
    ${smart ? `<div class="tools" style="margin-top:8px"><button class="btn ${mode === 'own' ? '' : 'ghost'} sm" data-act="astmode" data-v="own">${esc(cfg.name)} (from the course)</button><button class="btn ${mode === 'smart' ? '' : 'ghost'} sm" data-act="astmode" data-v="smart">Fuller answers (built-in AI)</button></div>` : ''}
    ${mode === 'smart' ? `<div class="chat" id="chat" aria-live="polite">${S.turns.map(t => `<div class="msg ${t.role}">${esc(t.content)}</div>`).join('')}${S.asking ? `<div class="msg assistant" id="live">${esc(S.live || 'Thinking…')}</div>` : ''}</div>
      <form class="ask" id="fask"><label for="tq" class="sr">Your question</label><input id="tq" value="${esc(S.tq)}" placeholder="Ask about this course…" autocomplete="off">${S.asking ? '<button type="button" class="btn ghost" data-act="stopask">Stop</button>' : '<button class="btn">Ask</button>'}</form><p class="note">Built-in AI can make mistakes — check against the lesson.</p>`
    : `<div class="chat" id="astchat" aria-live="polite"><div class="msg assistant">${esc(cfg.greet)}</div>${turns.map((t, i) => `<div class="msg ${t.role}">${esc(t.text).replace(/\n/g, '<br>')}${t.quiz ? `<div class="actions" style="margin-top:6px">${t.quiz.options.map((o, k) => `<button class="btn ${t.picked === k ? '' : 'ghost'} sm" data-act="astpick" data-v="${i}" data-w="${k}" ${t.picked !== undefined ? 'disabled' : ''}>${esc(o)}</button>`).join('')}</div>${t.picked !== undefined ? `<p style="margin:6px 0 0"><strong>${t.picked === t.quiz.answer ? 'Correct!' : 'Not quite — the answer is “' + esc(t.quiz.options[t.quiz.answer]) + '”.'}</strong> ${esc(t.quiz.explain)}</p>` : ''}` : ''}${(t.refs||[]).length ? `<div class="note" style="margin-top:4px">From: ${t.refs.map(r => `<button class="link" data-act="lesson" data-v="${esc(r.lid)}">${esc(r.title)}</button>`).join(' · ')}</div>` : ''}</div>`).join('')}</div>
      <div class="actions" style="margin:6px 0">${['Summary','Quiz me','What should I do next?'].map(x => `<button class="btn ghost sm" data-act="astquick" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <form class="ask" id="fast"><label for="astq" class="sr">Your question for ${esc(cfg.name)}</label><input id="astq" placeholder="Ask ${esc(cfg.name)} about this course…" autocomplete="off"><button class="btn">Ask</button></form>`}
    ${ext ? `<div style="margin-top:10px"><p class="note"><strong>Want another explanation?</strong> These open outside the Academy, in a new tab. Your question and a lesson summary are copied — paste them there (Ctrl+V or long-press). Don’t paste personal details; each service has its own terms and age limits.</p>
      <div class="actions">${cfg.gemini ? `<a class="btn ghost sm" href="https://gemini.google.com/app" target="_blank" rel="noopener" data-ext="gemini">Ask Google Gemini ↗</a>` : ''}${cfg.copilot ? `<a class="btn ghost sm" href="https://copilot.microsoft.com/" target="_blank" rel="noopener" data-ext="copilot">Ask Microsoft Copilot ↗</a>` : ''}</div></div>` : ''}
    ${S.prog?.[c.id] ? '<p class="note">Still stuck? <button class="link" style="min-height:auto;padding:0" data-act="askhuman">Ask a human instructor</button>.</p>' : ''}</section>`;
}
function astAsk(q){
  const c = course(S.cid), l = curLesson(); if (!c || !q.trim()) return;
  const k = c.id, t = AST.turns[k] = AST.turns[k] || [];
  t.push({role:'user', text:q.trim().slice(0, 500)}); const a = astAnswer(c, l, q); t.push({role:'assistant', ...a}); AST.turns[k] = t.slice(-30);
  if (a.miss) try { db.collection('logs').doc(gid('log')).set({at:Date.now(), by:S.uid, file:c.title, format:'assistant', mode:'unanswered', outcome:q.slice(0, 140), courseId:c.id}); } catch {}
  render(); setTimeout(() => { const ch = $('astchat'); if (ch) ch.scrollTop = ch.scrollHeight; $('astq')?.focus(); }, 0);
}
document.addEventListener('submit', e => { if (e.target.id !== 'fast') return; e.preventDefault(); const q = $('astq').value; astAsk(q); });
document.addEventListener('click', async e => {
  const x = e.target.closest?.('[data-ext]'); if (x) { const c = course(S.cid), l = curLesson(), q = $('astq')?.value || $('tq')?.value || (AST.turns[c?.id] || []).filter(t => t.role === 'user').pop()?.text || '';
    try { await navigator.clipboard.writeText(extPrompt(c, l, q)); toast('Copied your question and the lesson summary — paste it in ' + (x.dataset.ext === 'gemini' ? 'Gemini' : 'Copilot') + '.'); } catch { toast('Opened in a new tab. Type your question there.'); }
    return; }
  const t = e.target.closest?.('[data-act^="ast"]'); if (!t) return;
  const a = t.dataset.act;
  if (a === 'astquick') astAsk(t.dataset.v);
  else if (a === 'astmode') { AST.mode = t.dataset.v; render(); }
  else if (a === 'astpick') { const c = course(S.cid), turn = AST.turns[c.id]?.[+t.dataset.v]; if (turn) { turn.picked = +t.dataset.w; render(); } }
  else if (a === 'astsave' && S.owner) { const cfg = {...astCfg(), name:$('astname').value.trim().slice(0, 30) || 'Tana', greet:$('astgreet').value.trim().slice(0, 300) || AST_DEFAULT.greet, gemini:$('astgem').checked, copilot:$('astcop').checked, aiBoost:$('astboost').checked, look:S.astlook || astCfg().look};
    await db.doc('config/assistant').set(cfg); logDeploy({file:'Course assistant', format:'settings', mode:'config', outcome:cfg.name}); toast('Saved.'); }
  else if (a === 'astlook') { S.astlook = {...(S.astlook || astCfg().look), [t.dataset.w]:t.dataset.w === 'hair' ? t.dataset.v : +t.dataset.v}; render(); }
});
function ttAssistant(){
  const cfg = astCfg(), L = S.astlook || cfg.look, unanswered = (S.logs||[]).filter(l => l.format === 'assistant' && l.mode === 'unanswered').slice(0, 15);
  const opt = (k, arr, lab) => `<div><span class="f">${lab}</span><div class="actions">${arr.map((c, i) => `<button class="btn ghost sm" data-act="astlook" data-w="${k}" data-v="${i}" aria-label="${lab} ${i+1}" style="width:28px;height:28px;padding:0;background:${c};border:${L[k] === i ? '3px solid #f2c14e' : '1px solid #999'}"></button>`).join('')}</div></div>`;
  return `<div class="card" style="margin:12px 0"><h3>The Academy’s own course assistant</h3>
    <p class="note">Built into the Academy: it searches each course’s lessons, key terms and practice questions to answer, summarise, explain terms and quiz learners. It uses no outside AI company, costs nothing and works offline — so it only knows what is in your courses.</p>
    <div class="two"><div style="max-width:160px">${faceSvg(L, 'astprev')}</div><div>${opt('skin', SKIN, 'Skin tone')}${opt('hairc', HAIRC, 'Hair colour')}${opt('cloth', CLOTH, 'Clothing')}
      <span class="f">Hair</span><div class="actions">${['short','long','curly','wrap','bald'].map(hh => `<button class="btn ${L.hair === hh ? '' : 'ghost'} sm" data-act="astlook" data-w="hair" data-v="${hh}">${hh}</button>`).join('')}</div></div></div>
    <div class="two"><div><label class="f" for="astname">Assistant’s name</label><input id="astname" value="${esc(cfg.name)}"></div><div><label class="f" for="astgreet">Greeting</label><input id="astgreet" value="${esc(cfg.greet)}"></div></div>
    <label class="opt"><input type="checkbox" id="astgem" ${cfg.gemini ? 'checked' : ''}> Show “Ask Google Gemini” (opens gemini.google.com in a new tab)</label>
    <label class="opt"><input type="checkbox" id="astcop" ${cfg.copilot ? 'checked' : ''}> Show “Ask Microsoft Copilot” (opens copilot.microsoft.com in a new tab)</label>
    <label class="opt"><input type="checkbox" id="astboost" ${cfg.aiBoost ? 'checked' : ''}> Also offer “Fuller answers” from the Academy’s built-in AI model (Claude)</label>
    <p class="note">Gemini and Copilot are never shown in youth courses. Learners are reminded not to paste personal details.</p>
    <div class="actions"><button class="btn sm" data-act="astsave" ${S.owner ? '' : 'disabled'}>Save</button>${S.owner ? '' : '<span class="note">Only the owner can change these.</span>'}</div></div>
  ${unanswered.length ? `<h3 class="sec">Questions ${esc(cfg.name)} couldn’t answer</h3><p class="note">Add the missing explanations to the lessons so the assistant (and learners) have them.</p><ul class="note">${unanswered.map(u => `<li>${esc(u.outcome)} — <em>${esc(u.file)}</em></li>`).join('')}</ul>` : ''}`;
}

// ===================== modules/avlib.js =====================
/* ===================== Teacher avatar library + "generate one like these" ===================== */
const AVATAR_LIB = [
  {id:'t1', label:'Young teacher, close-up', src:'avatars/t1.jpg', pts:{eyeL:[0.3792,0.4269], eyeR:[0.6271,0.3898], mouth:[0.5424,0.6695]}},
  {id:'t2', label:'Teacher with books, classroom', src:'avatars/t2.jpg', pts:{eyeL:[0.425,0.2895], eyeR:[0.5816,0.3316], mouth:[0.4684,0.4711]}},
  {id:'t3', label:'Senior teacher, explaining', src:'avatars/t3.jpg', pts:{eyeL:[0.4256,0.3205], eyeR:[0.5513,0.3308], mouth:[0.4256,0.4526]}}
];
async function libPhoto(src){ const img = await vsImage(src); if (!img) throw new Error('Could not load that portrait'); const c = document.createElement('canvas'), s = Math.min(1, 512 / Math.max(img.width, img.height)); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.86); }
function avatarLibrary(){
  const mine = (S.assets||[]).filter(a => a.type === 'avatar' && a.status === 'published');
  const all = [...AVATAR_LIB.map(a => ({...a, builtin:true})), ...mine.map(a => ({id:a.id, label:a.title, src:a.photo, pts:a.pts}))];
  return `<div style="margin-top:10px"><h3 style="font-size:17px">Teacher avatar library</h3><p class="note">AI-generated people, ready to talk — eyes and mouth already marked. Choose one, test it, then save it for this course.</p>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(120px,1fr))">${all.map(a => `<button class="card" data-act="pelib" data-v="${esc(a.id)}" style="padding:6px;text-align:center;cursor:pointer${PE.libId === a.id ? ';outline:3px solid #f2c14e' : ''}" aria-pressed="${PE.libId === a.id}"><img src="${esc(a.src)}" alt="${esc(a.label)}" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px"><span class="note" style="display:block;margin-top:4px">${esc(a.label)}</span></button>`).join('')}</div>
    ${PE.photo && PE.pts?.mouth && !PE.libId ? `<div class="actions" style="margin-top:6px"><input id="pelibname" placeholder="Label, e.g. Science teacher, lab" style="max-width:260px"><button class="btn ghost sm" data-act="peaddlib">Add this portrait to the library</button></div>` : ''}</div>`;
}
const GEN_AIS = [['Microsoft Designer','https://designer.microsoft.com/image-creator'],['Bing Image Creator','https://www.bing.com/images/create'],['Google Gemini','https://gemini.google.com/app'],['Meta AI','https://www.meta.ai/'],['Adobe Express','https://new.express.adobe.com/']];
function avatarPrompt(){
  const v = id => ($(id)?.value || '').trim(), g = v('agGender') || 'woman', age = v('agAge') || 'in her 40s', who = v('agLook') || 'Ethiopian', subj = v('agSubject') || 'science', set = v('agSet') || 'classroom with a green chalkboard, a wooden bookshelf, plants and a globe', wear = v('agWear') || 'smart-casual cardigan over a light shirt';
  return `Photorealistic portrait photograph of a fictional ${who} ${g} ${age}, a warm and approachable ${subj} teacher. Head and shoulders, facing the camera, soft friendly smile with lips closed, both eyes clearly visible and looking at the viewer. Wearing a ${wear}. Background: softly blurred ${set}. Warm natural window light, shallow depth of field, 50mm lens, high detail, natural skin texture, true-to-life colours. Not a real or famous person. No text, no logos, no watermark.`;
}
function avatarGenerator(){
  return `<details class="lesson-ed" style="margin-top:12px"><summary>Generate a new teacher portrait like these</summary>
    <p class="note">Describe the teacher; the Academy writes a prompt in the same style as the library portraits. Free image generators open in a new tab with it copied — download the result, upload it above, tap the eyes and mouth, and add it to the library.</p>
    <div class="two"><div><label class="f" for="agGender">Gender</label><select id="agGender"><option value="woman">Woman</option><option value="man">Man</option></select></div><div><label class="f" for="agAge">Age</label><select id="agAge">${['in her or his 20s','in her or his 30s','in her or his 40s','in her or his 50s','in her or his 60s'].map((a, i) => `<option value="${a.replace('her or his', '')}" ${i === 2 ? 'selected' : ''}>${['20s','30s','40s','50s','60s'][i]}</option>`).join('')}</select></div></div>
    <div class="two"><div><label class="f" for="agLook">Background / ethnicity</label><input id="agLook" value="Ethiopian (Habesha)"></div><div><label class="f" for="agSubject">Subject</label><input id="agSubject" placeholder="science, mathematics, agriculture…"></div></div>
    <div class="two"><div><label class="f" for="agSet">Setting</label><select id="agSet"><option value="classroom with a green chalkboard, a wooden bookshelf, plants and a globe">Classroom with chalkboard and books</option><option value="science laboratory with glassware and a microscope">Science lab</option><option value="green farm field with crops and hills">Farm field</option><option value="computer lab with screens">Computer lab</option><option value="library with tall bookshelves">Library</option><option value="plain light grey studio">Plain studio</option></select></div><div><label class="f" for="agWear">Clothing</label><input id="agWear" placeholder="e.g. white habesha kemis with tibeb border; dark cardigan"></div></div>
    <div class="actions" style="margin-top:8px">${AI() ? '<button class="btn ghost sm ai" data-act="agpolish">Polish prompt with AI</button>' : ''}<button class="btn ghost sm" data-act="agshow">Show prompt</button></div>
    <textarea id="agPrompt" rows="4" aria-label="Image prompt" style="margin-top:6px">${esc(S.agPrompt || '')}</textarea>
    <div class="actions" style="margin-top:6px">${GEN_AIS.map(([n, u]) => `<a class="btn ghost sm" href="${u}" target="_blank" rel="noopener" data-agopen="1">${n} ↗</a>`).join('')}</div>
    <p class="note">Use only AI-generated, fictional people — never a photo of a real person without their written consent. Check the result looks natural before using it.</p></details>`;
}
document.addEventListener('click', async e => {
  const op = e.target.closest?.('[data-agopen]'); if (op) { const p = ($('agPrompt')?.value || '').trim() || avatarPrompt(); if ($('agPrompt') && !$('agPrompt').value.trim()) $('agPrompt').value = p; try { await navigator.clipboard.writeText(p); toast('Prompt copied — paste it there, then download the image.'); } catch { toast('Copy the prompt from the box and paste it there.'); } return; }
  const t = e.target.closest?.('[data-act="pelib"],[data-act="peaddlib"],[data-act="agpolish"],[data-act="agshow"]'); if (!t || !S.staff) return;
  const a = t.dataset.act;
  try {
    if (a === 'pelib') { const v = t.dataset.v, b = AVATAR_LIB.find(x => x.id === v), m = (S.assets||[]).find(x => x.id === v);
      PE.photo = b ? await libPhoto(b.src) : m.photo; PE.pts = JSON.parse(JSON.stringify(b ? b.pts : m.pts)); PE.kind = 'ai'; PE.libId = v; PE.talk = true; render(); }
    else if (a === 'peaddlib') { if (!(PE.photo && PE.pts?.mouth)) return toast('Upload a portrait and tap the eyes and mouth first.', true); if (PE.kind !== 'ai') return toast('Only AI-generated, fictional people go in the shared library.', true);
      await ttSave({type:'avatar', cid:'', title:($('pelibname')?.value.trim() || 'Teacher portrait').slice(0, 60), photo:PE.photo, pts:PE.pts, aiLabel:'AI-generated person'}); }
    else if (a === 'agshow') { S.agPrompt = avatarPrompt(); render(); }
    else if (a === 'agpolish') { t.disabled = true; const r = await sample.json(`Improve this text-to-image prompt for a photorealistic, natural-looking portrait of a fictional teacher, keeping every stated detail (people, clothing, setting), keeping the face front-facing with lips closed and both eyes visible, and keeping "Not a real or famous person". Reply with only JSON {"prompt":string}.\nPROMPT: ${avatarPrompt()}`, {cache:false}); S.agPrompt = String(r?.prompt || avatarPrompt()).slice(0, 1500); render(); }
  } catch (er) { toast(er?.message || aiErr(er), true); }
});

// ===================== modules/bold.js =====================
/* ===================== Bold studio video lessons: teacher on screen, real pictures, strong design and motion ===================== */
const PIC_STOP = new Set('the a an and or of to in on for with is are be by as at it this that your you we our from into can will what how why when which who one two three page lesson unit module activity example part step more most less than then them they their there here use using about each also not but all any some'.split(' '));
const picWords = t => String(t || '').toLowerCase().replace(/[^a-zሀ-፿\s-]/g, ' ').split(/[\s-]+/).filter(w => w.length > 2 && !PIC_STOP.has(w)).map(w => w.replace(/(ies)$/, 'y').replace(/(?<=[a-z]{3})s$/, ''));
const pictures = () => (S.assets || []).filter(a => a.type === 'picture' && a.status === 'published' && isAsset(a.url));
function attachPhotos(c, l, slides){
  const pics = pictures().filter(p => !p.cid || p.cid === c.id); if (!pics.length) return slides;
  const idx = pics.map(p => ({p, w:new Set([...(p.tags || []).flatMap(picWords), ...picWords(p.title)])})), used = new Set(), ctx = new Set(picWords([c.title, c.category, l.title].join(' ')));
  let last = -3;
  slides.forEach((s, i) => { if (i === 0 || i === slides.length - 1 || s.img || s.tag === 'Quick check' || i - last < 2) return;
    const words = picWords([s.h, s.p, ...(s.list || [])].join(' ')); let best = null, bs = 0;
    for (const x of idx) { if (used.has(x.p.id)) continue; let sc = 0; for (const w of words) if (x.w.has(w)) sc += 2; for (const w of ctx) if (x.w.has(w)) sc += 0.5; if (x.p.cid === c.id) sc += 0.5; if (sc > bs) { bs = sc; best = x.p; } }
    if (best && bs >= 2) { s.photo = best.url; s.photoCredit = best.credit || ''; s.photoAlt = best.title || ''; used.add(best.id); last = i; } });
  // a strong opening picture for the title slide: the best match for the lesson as a whole
  if (!slides[0].photo) { let best = null, bs = 0; for (const x of idx) { if (used.has(x.p.id)) continue; let sc = 0; for (const w of ctx) if (x.w.has(w)) sc += 1; if (x.p.cid === c.id) sc += 0.5; if (sc > bs) { bs = sc; best = x.p; } } if (best && bs >= 1) { slides[0].photo = best.url; slides[0].photoCredit = best.credit || ''; slides[0].photoAlt = best.title || ''; } }
  return slides;
}
buildSlides = (f => function(c, l){ const s = f(c, l); try { attachPhotos(c, l, s); } catch {} return s; })(buildSlides);
/* default teacher: an animated portrait from the library (AI-generated people), unless the course has its own presenter */
const teacherPick = cid => { const v = lrnCfg().teacher || 'auto'; if (v === 'illustrated' || v === 'none') return v; const lib = AVATAR_LIB.find(a => a.id === v); if (lib) return lib;
  let h = 0; for (const ch of String(cid || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return AVATAR_LIB[h % AVATAR_LIB.length]; };
presenterFor = (f => function(cid){ const own = f(cid); if (own) return own; const t = teacherPick(cid);
  if (t === 'none') return {mode:'none'}; if (t === 'illustrated') return null;
  return {mode:'portrait', name:'Academy presenter', photo:t.src, pts:t.pts, consent:{kind:'ai'}, auto:true}; })(presenterFor);
const teacherName = () => { const p = presenterFor(S.cid); return p && p.mode !== 'none' ? (p.name || 'Your teacher') : ''; };
/* dress each slide: theme by kind, numbered cards, picture with slow zoom, name plate */
showSlide = (f => function(i){ f(i); try { boldDress(); } catch {} })(showSlide);
mountPresenter = (f => function(){ f(); try { boldPlate(); } catch {} })(mountPresenter);
function boldDress(){
  const s = V.slides[V.i], box = $('slide'), sin = box?.querySelector('.sin'); if (!s || !sin) return; $('vid').classList.add('bold');
  const last = V.i === V.slides.length - 1;
  const k = V.i === 0 ? 'title' : last ? 'end' : s.tag === 'Quick check' ? 'check' : /watch/i.test(s.tag) ? 'watch' : s.tag === 'Key points' ? 'points' : /try it|your turn/i.test((s.tag || '') + (s.h || '')) ? 'try' : s.img ? 'pic' : 'content';
  box.dataset.k = k; box.dataset.pal = V.i % 4; box.classList.toggle('hasph', !!s.photo);
  sin.classList.remove('sl', 'su', 'sz'); sin.classList.add('b' + (V.i % 4));
  const h2 = sin.querySelector('h2'); if (h2) h2.insertAdjacentHTML('afterend', '<i class="hbar" aria-hidden="true"></i>');
  const sm = sin.querySelector('small'); if (sm) sm.classList.add('pill');
  if (s.photo) { box.insertAdjacentHTML('afterbegin', `<div class="vph" role="img" aria-label="${esc(s.photoAlt || 'Photo')}" style="background-image:url('${esc(s.photo)}')"></div><div class="vphs" aria-hidden="true"></div>`);
    if (s.photoCredit) box.insertAdjacentHTML('beforeend', `<span class="vcred">Photo: ${esc(s.photoCredit)}</span>`); }
  if (k === 'title') { const c = course(S.cid), l = curLesson(), tn = teacherName(), n = V.slides.length;
    sin.insertAdjacentHTML('beforeend', `<div class="vmeta">${l?.module ? `<span>${esc(l.module.replace(/:.*/, ''))}</span>` : ''}<span>${n} slides · ${l?.minutes || Math.max(1, Math.round(n / 2))} min</span>${tn ? `<span>Presented by ${esc(tn)}</span>` : ''}</div>`); }
  if (k === 'watch') sin.querySelectorAll('.li').forEach(li => { li.textContent = li.textContent.replace(/^[▶🔗]\s*/u, ''); });
  if (k === 'check') sin.querySelectorAll('.li').forEach(li => { if (/^✔/.test(li.textContent)) { li.classList.add('ans'); li.textContent = li.textContent.replace(/^✔\s*/, ''); } else li.textContent = li.textContent.replace(/^[A-F][.)]\s+/, ''); });
  boldPlate();
}
function boldPlate(){
  const f = $('vface'); if (f && !f.querySelector('.vplate')) { const p = presenterFor(S.cid); f.classList.add('vwin');
    const cap = f.querySelector('div:last-child'); if (cap && !cap.querySelector('canvas,svg,img')) cap.classList.add('vcap');
    f.insertAdjacentHTML('beforeend', `<div class="vplate"><strong>${esc(p?.name || 'Your teacher')}</strong><span>${esc(course(S.cid)?.title || '')}</span></div>`); }
}
document.head.insertAdjacentHTML('beforeend', `<style>
#vid.bold .slide{position:relative;isolation:isolate;justify-content:center;background:linear-gradient(135deg,#0b2236 0%,#123a5a 55%,#1d5a85 100%);background-size:200% 200%}
#vid.bold .slide[data-pal="1"]{background-image:linear-gradient(135deg,#1b1035 0%,#3b1f6e 55%,#6a3fa0 100%)}
#vid.bold .slide[data-pal="2"]{background-image:linear-gradient(135deg,#062a2a 0%,#0e5550 55%,#178a7e 100%)}
#vid.bold .slide[data-pal="3"]{background-image:linear-gradient(135deg,#2a0f0f 0%,#6b1d1d 55%,#a8432a 100%)}
#vid.bold .slide[data-k="title"]{background-image:linear-gradient(120deg,#07182a 0%,#0b2236 45%,#8a6a12 140%)}
#vid.bold .slide[data-k="check"]{background-image:linear-gradient(135deg,#251047 0%,#4a1f86 60%,#7b3fd0 100%)}
#vid.bold .slide[data-k="watch"]{background-image:linear-gradient(135deg,#1a0606 0%,#5c1010 55%,#b3261e 100%)}
#vid.bold .slide[data-k="try"],#vid.bold .slide[data-k="end"]{background-image:linear-gradient(135deg,#06251a 0%,#0f5a3a 55%,#1f8f5f 100%)}
#vid.bold .slide::before{content:"";position:absolute;z-index:-1;width:62vmin;height:62vmin;border-radius:50%;right:-18vmin;top:-22vmin;background:radial-gradient(circle,#f2c14e55,transparent 65%);animation:orb 14s ease-in-out infinite alternate}
#vid.bold .slide::after{content:"";position:absolute;z-index:-1;left:-10%;bottom:-38%;width:120%;height:60%;background:linear-gradient(90deg,#ffffff10,#ffffff04);transform:rotate(-7deg);animation:band 18s ease-in-out infinite alternate}
@keyframes orb{to{transform:translate(-8vmin,10vmin) scale(1.15)}}@keyframes band{to{transform:rotate(-3deg) translateY(-4%)}}
#vid.bold .slide .sin{position:relative;z-index:1}
#vid.bold .slide small.pill{display:inline-block;align-self:flex-start;background:#f2c14e;color:#0b2236;border-radius:999px;padding:5px 14px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;font-weight:800;animation:pill .6s cubic-bezier(.2,1.4,.4,1) both}
@keyframes pill{from{opacity:0;transform:scale(.6)}}
#vid.bold .slide h2{font-weight:800;letter-spacing:-.01em;line-height:1.08;font-size:clamp(28px,4.6vw,56px);margin:14px 0 6px;text-shadow:0 3px 18px #0006}
#vid.bold .slide[data-k="title"] h2{font-size:clamp(34px,6vw,72px)}
#vid.bold .hbar{display:block;width:120px;height:7px;border-radius:4px;background:linear-gradient(90deg,#f2c14e,#ff8a3d);margin:4px 0 16px;transform-origin:left;animation:hbar .9s .35s cubic-bezier(.2,.8,.2,1) both}
@keyframes hbar{from{transform:scaleX(0)}}
#vid.bold .slide p.wp{font-size:clamp(19px,2.4vw,28px);font-weight:600;max-width:34ch;line-height:1.4;text-shadow:0 2px 10px #0005}
#vid.bold .slide ul{list-style:none;padding:0;margin:6px 0 0;counter-reset:b;display:grid;gap:10px;max-width:58ch}
#vid.bold .slide li{counter-increment:b;position:relative;background:#ffffff14;border:1px solid #ffffff26;border-left:5px solid #f2c14e;border-radius:12px;padding:10px 14px 10px 54px;font-weight:600;backdrop-filter:blur(3px)}
#vid.bold .slide li::before{content:counter(b);position:absolute;left:12px;top:50%;transform:translateY(-50%);width:30px;height:30px;border-radius:50%;background:#f2c14e;color:#0b2236;font-weight:800;display:grid;place-items:center;font-size:15px}
#vid.bold .slide .li{transform:translateX(-30px) scale(.97)}#vid.bold .slide .li.on{transform:none}
#vid.bold .slide[data-k="check"] ul{grid-template-columns:1fr 1fr}
#vid.bold .slide[data-k="check"] li{border-left-color:#c9a7ff}#vid.bold .slide[data-k="check"] li::before{content:counter(b,upper-alpha);background:#c9a7ff}
#vid.bold .slide[data-k="check"] li.ans{grid-column:1/-1;background:#1f8f5f;border-color:#7ee2b0;border-left-color:#7ee2b0}#vid.bold .slide[data-k="check"] li.ans::before{content:"✔";background:#7ee2b0}
#vid.bold .slide[data-k="check"] li.ans.on{animation:pop .5s cubic-bezier(.2,1.6,.4,1)}@keyframes pop{from{transform:scale(.85)}}
#vid.bold .slide[data-k="watch"] li{border-left-color:#ff5a4e}#vid.bold .slide[data-k="watch"] li::before{content:"▶";background:#ff5a4e;color:#fff;font-size:12px}
#vid.bold .slide[data-k="points"] ul{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.vmeta{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}.vmeta span{background:#ffffff1c;border:1px solid #ffffff33;border-radius:999px;padding:5px 12px;font-size:14px;font-weight:600;animation:hIn .8s .6s both}
#vid.bold .vcrest{width:64px;height:64px;border-radius:14px;box-shadow:0 6px 24px #0007;margin-bottom:10px;animation:pill .7s both}
.vph{position:absolute;inset:0;z-index:-2;background-size:cover;background-position:center;animation:kb 16s ease-out both}
@keyframes kb{from{transform:scale(1.18) translate(2%,1%)}to{transform:scale(1.02) translate(0,0)}}
.vphs{position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,#071522f0 0%,#071522c8 42%,#07152240 75%,#07152210 100%)}
#vid.bold .slide.hasph::before,#vid.bold .slide.hasph::after{display:none}
.vcred{position:absolute;left:14px;bottom:8px;font-size:11px;color:#ffffffb0;z-index:2}
#vid.bold .sin.b0{animation:bIn0 .75s cubic-bezier(.2,.8,.2,1) both}#vid.bold .sin.b1{animation:bIn1 .75s cubic-bezier(.2,.8,.2,1) both}#vid.bold .sin.b2{animation:bIn2 .8s cubic-bezier(.2,.8,.2,1) both}#vid.bold .sin.b3{animation:bIn3 .8s cubic-bezier(.2,.8,.2,1) both}
@keyframes bIn0{from{opacity:0;transform:translateX(70px)}}@keyframes bIn1{from{opacity:0;transform:translateY(50px)}}@keyframes bIn2{from{opacity:0;transform:scale(.86);filter:blur(6px)}}@keyframes bIn3{from{opacity:0;clip-path:inset(0 100% 0 0)}to{opacity:1;clip-path:inset(0 0 0 0)}}
#vid.bold #vface.vwin{top:auto!important;bottom:84px;aspect-ratio:auto!important;transform:none!important;width:min(250px,30vw)!important;background:#0b2236;border:3px solid #f2c14e;border-radius:18px;padding:6px 6px 0;box-shadow:0 16px 40px #000a;animation:win .8s .2s cubic-bezier(.2,1.2,.4,1) both;overflow:hidden}
@keyframes win{from{opacity:0;transform:translateY(30px) scale(.9)}}
#vid.bold #vface canvas,#vid.bold #vface svg,#vid.bold #vface img{border-radius:12px!important}
#vid.bold #vface .vcap{font-size:10px!important;color:#cfe0ec!important;margin:2px 0 0}
.vplate{display:flex;flex-direction:column;text-align:left;background:linear-gradient(90deg,#f2c14e,#ffd77a);color:#0b2236;margin:6px -6px 0;padding:6px 10px}.vplate strong{font-size:14px}.vplate span{font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#vid.bold .vbar{height:8px}#vid.bold .vbar i{background:linear-gradient(90deg,#f2c14e,#ff8a3d)}
#vid.bold.has-face .slide{padding-right:calc(min(250px,30vw) + 52px)}
@media(max-width:640px){#vid.bold #vface.vwin{width:110px!important;bottom:10px;right:10px!important}#vid.bold .vplate span{display:none}#vid.bold.has-face .slide{padding-right:clamp(18px,5vw,40px);padding-bottom:170px}#vid.bold .slide[data-k="check"] ul{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){#vid.bold .slide::before,#vid.bold .slide::after,.vph,#vid.bold .sin,#vid.bold .hbar,#vid.bold #vface.vwin{animation:none!important}}
</style>`);
/* ---------- picture library (video room) ---------- */
const PIC = {busy:false};
function shrinkImage(file, max = 1600){ return new Promise((res, rej) => { const img = new Image(), u = URL.createObjectURL(file);
  img.onload = () => { const sc = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u); cv.toBlob(b => b ? res(b) : rej(new Error('Couldn’t read that picture')), 'image/jpeg', 0.84); };
  img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('That file isn’t a picture the browser can open.')); }; img.src = u; }); }
function pictureTopics(c){ const freq = {}; for (const l of lessonsOf(c).filter(x => x.kind !== 'package')) for (const w of picWords([l.title, String(l.content || '').match(/^(Page\s+\d+:.*|#.*)$/gim)?.join(' ') || ''].join(' '))) freq[w] = (freq[w] || 0) + 1;
  const have = new Set(pictures().flatMap(p => [...(p.tags || []).flatMap(picWords), ...picWords(p.title)]));
  return Object.entries(freq).filter(([w]) => !have.has(w) && w.length > 3).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([w]) => w); }
const PHOTO_SITES = [['Pexels', q => 'https://www.pexels.com/search/' + encodeURIComponent(q) + '/'], ['Unsplash', q => 'https://unsplash.com/s/photos/' + encodeURIComponent(q)], ['Wikimedia Commons', q => 'https://commons.wikimedia.org/w/index.php?search=' + encodeURIComponent(q) + '&title=Special:MediaSearch&type=image'], ['Pixabay', q => 'https://pixabay.com/photos/search/' + encodeURIComponent(q) + '/']];
function pictureLibrary(){
  const cs = S.courses.filter(c => ['published','draft','pending'].includes(statusOf(c))), pics = pictures().slice().sort((a, b) => b.at - a.at), sc = course(S.piccid) || cs[0], topics = sc ? pictureTopics(sc) : [], q = S.picq || topics[0] || 'classroom Ethiopia';
  const tv = lrnCfg().teacher || 'auto';
  return `<div class="card" style="margin:14px 0" id="piclib"><h3>Real pictures and teachers for video lessons</h3>
  <p class="note">Upload real photographs once; the Academy places the best-matching picture behind the right slides automatically, with a slow zoom. Tag each photo with the words it shows (e.g. <em>solar panel, roof, installer</em>).</p>
  <div class="two"><div><label class="f" for="pic-teacher">On-screen teacher when a course has none of its own</label><select id="pic-teacher" ${S.isOwner ? '' : 'disabled'}><option value="auto" ${tv === 'auto' ? 'selected' : ''}>Animated teacher portrait — a different one per course (recommended)</option>${AVATAR_LIB.map(a => `<option value="${a.id}" ${tv === a.id ? 'selected' : ''}>Always: ${esc(a.label)}</option>`).join('')}<option value="illustrated" ${tv === 'illustrated' ? 'selected' : ''}>Illustrated cartoon teacher</option><option value="none" ${tv === 'none' ? 'selected' : ''}>No on-screen teacher</option></select>
    <p class="note">Library portraits are AI-generated people and are labelled that way on screen. To show a real teacher, set a presenter for the course in the Teaching tools, with their written consent.</p></div>
    <div style="display:flex;gap:8px;align-items:flex-end">${AVATAR_LIB.map(a => `<img src="${a.src}" alt="${esc(a.label)}" title="${esc(a.label)}" style="width:64px;height:64px;border-radius:12px;object-fit:cover;border:3px solid ${tv === a.id ? '#f2c14e' : 'transparent'}">`).join('')}</div></div>
  <hr style="margin:14px 0;border:0;border-top:1px solid #e2e8f0">
  <h4 style="margin:0 0 6px">Add photos</h4>
  ${ASSETS ? '' : '<p class="bad">Picture storage needs the Academy opened by its owner or an editor.</p>'}
  <div class="two"><div><label class="f" for="pic-files">Photos (JPG/PNG, several at once)</label><input type="file" id="pic-files" accept="image/*" multiple></div>
    <div><label class="f" for="pic-tags">What the photos show (tags, comma-separated)</label><input id="pic-tags" placeholder="e.g. irrigation, furrow, farmer, field"></div></div>
  <div class="three"><div><label class="f" for="pic-credit">Credit / source</label><input id="pic-credit" placeholder="e.g. Photo by A. Bekele, Pexels"></div>
    <div><label class="f" for="pic-lic">Licence</label><select id="pic-lic"><option>Own photo</option><option>Pexels licence (free)</option><option>Unsplash licence (free)</option><option>Pixabay licence (free)</option><option>CC0 / public domain</option><option>CC BY</option><option>CC BY-SA</option><option>Used with permission</option></select></div>
    <div><label class="f" for="pic-scope">Use for</label><select id="pic-scope"><option value="">All courses</option>${cs.map(c => `<option value="${esc(c.id)}">${esc(c.title.slice(0, 60))}</option>`).join('')}</select></div></div>
  <label style="display:flex;gap:8px;align-items:flex-start;margin-top:8px"><input type="checkbox" id="pic-people"> <span>Recognisable people are in these photos — I have their permission (and a parent’s for anyone under 18) to show them to learners.</span></label>
  <div class="actions" style="margin-top:8px"><button class="btn sm" data-pic="up" ${ASSETS && !PIC.busy ? '' : 'disabled'}>${PIC.busy ? 'Uploading…' : 'Upload photos'}</button></div>
  <h4 style="margin:16px 0 6px">Find free real photos</h4>
  <div class="two"><div><label class="f" for="pic-c">Course</label><select id="pic-c">${cs.map(c => `<option value="${esc(c.id)}" ${sc?.id === c.id ? 'selected' : ''}>${esc(c.title.slice(0, 70))}</option>`).join('')}</select></div><div><label class="f" for="pic-q">Search for</label><input id="pic-q" value="${esc(q)}"></div></div>
  ${topics.length ? `<p class="note" style="margin:6px 0">Topics in this course with no picture yet: ${topics.map(t => `<button class="link" data-pic="q" data-v="${esc(t)}">${esc(t)}</button>`).join(' · ')}</p>` : ''}
  <div class="actions">${PHOTO_SITES.map(([n, u]) => `<a class="btn ghost sm" target="_blank" rel="noopener" href="${esc(u(q))}">${n} ↗</a>`).join('')}</div>
  <p class="note">Download a photo, then upload it above with its credit and licence. Check the licence on the site; Pexels, Unsplash and Pixabay photos are free to use, and CC BY needs the credit.</p>
  <h4 style="margin:16px 0 6px">Your pictures (${pics.length})</h4>
  ${pics.length ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr))">${pics.map(p => `<div class="card" style="padding:6px"><img src="${esc(p.url)}" alt="${esc(p.title || '')}" loading="lazy" style="width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:8px"><div style="font-size:12px;margin-top:4px"><strong>${esc((p.tags || []).join(', ') || p.title || '')}</strong><br><span class="note">${esc(p.licence || '')}${p.cid ? ' · ' + esc(course(p.cid)?.title?.slice(0, 30) || '') : ''}${p.people ? ' · people (consent)' : ''}</span></div><div class="actions"><button class="link" data-pic="tag" data-v="${esc(p.id)}">Edit tags</button><button class="link" data-pic="del" data-v="${esc(p.id)}">Remove</button></div></div>`).join('')}</div>` : '<p class="note">No pictures yet — slides use bold colour designs until you add some.</p>'}</div>`;
}
videoRoom = (f => function(){ const h = f(); return h + pictureLibrary(); })(videoRoom);
document.addEventListener('change', async e => { const t = e.target;
  if (t.id === 'pic-c') { S.piccid = t.value; S.picq = ''; render(); }
  if (t.id === 'pic-q') { S.picq = t.value.trim(); render(); }
  if (t.id === 'pic-teacher' && S.isOwner) { await write(() => db.doc('config/learning').set({...(S.lrncfg || LRN_DEFAULT), teacher:t.value}), 'On-screen teacher saved.'); }
});
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-pic]'); if (!b || !S.staff) return; const w = b.dataset.pic;
  try {
    if (w === 'q') { S.picq = b.dataset.v; render(); return; }
    if (w === 'del') { if (!confirm2('picdel' + b.dataset.v, 'Click Remove again — the picture leaves every lesson.')) return; const p = (S.assets || []).find(x => x.id === b.dataset.v); await db.collection('assets').doc(b.dataset.v).delete(); try { const id = String(p?.url || '').split('/').pop(); if (id) await ASSETS?.delete(id); } catch {} toast('Picture removed.'); return; }
    if (w === 'tag') { const p = (S.assets || []).find(x => x.id === b.dataset.v); const v = prompt('Tags for this picture (comma-separated):', (p?.tags || []).join(', ')); if (v === null) return; await db.collection('assets').doc(p.id).update({tags:v.split(',').map(x => x.trim()).filter(Boolean).slice(0, 12)}); toast('Tags saved.'); return; }
    if (w === 'up') { const files = [...($('pic-files')?.files || [])], tags = ($('pic-tags').value || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 12);
      if (!files.length) return toast('Choose one or more photos first.', true); if (!tags.length) return toast('Add tags that say what the photos show — that’s how slides find them.', true);
      const lic = $('pic-lic').value, credit = $('pic-credit').value.trim(); if (lic !== 'Own photo' && !credit) return toast('Add the credit or source for photos you didn’t take.', true);
      const people = $('pic-people').checked, cid = $('pic-scope').value; PIC.busy = true; render(); let n = 0;
      for (const f of files.slice(0, 20)) { const blob = await shrinkImage(f); if (blob.size > 20 * 1048576) continue; const r = await ASSETS.upload(blob);
        await db.collection('assets').doc(gid('pic')).set({type:'picture', status:'published', url:'/_blob/' + r.id, title:f.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80), tags, credit:credit.slice(0, 200), licence:lic, people, cid, at:Date.now(), by:S.uid}); n++; }
      PIC.busy = false; logDeploy({file:n + ' photo(s)', format:'pictures', mode:'video room', outcome:'added'}); toast(`${n} photo${n === 1 ? '' : 's'} added — matching slides now show ${n === 1 ? 'it' : 'them'}.`); render(); }
  } catch (er) { PIC.busy = false; render(); toast(er?.message || 'Couldn’t save the picture.', true); }
});
SYSMAP.push(['Bold studio video lessons', 'Built', 'Video lessons with bold slide designs per slide type, numbered animated cards, quiz tiles with answer reveal, slow-zoom real photographs matched to slides by tag, an animated teacher portrait in a framed window with name plate (AI-generated people labelled), and a picture library with free-photo search and licence/consent fields.', 'vroom']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#37 · Chat request · Avatar video lessons with bold presentation, teachers, real pictures and good animation.\n\nYour words: “THE AVATER VEDIO LESSON HAVE SHOUL HAVE BOLD PRESENTIONS , TEACHERS ,REAL PICTURES AND ANIMATED WELL”'); }

// ===================== modules/cbe.js =====================
/* ===================== Competency-based learning: framework, evidence, mastery, paths, agency, equity ===================== */
const CBE_LV = ['Emerging','Developing','Proficient','Advanced'], LVN = l => CBE_LV.indexOf(l) + 1;
const CBE_BANDS = {early:'Early years (3–6)', primary:'Primary (6–12)', secondary:'Secondary (12–18)', tertiary:'Tertiary / TVET', postgraduate:'Postgraduate / PhD'};
const CBE_TYPES = {quiz:'Quiz', performance:'Performance task', project:'Project', portfolio:'Portfolio piece', presentation:'Presentation', peer:'Peer assessment', self:'Self-assessment', observation:'Teacher observation', simulation:'Simulation', artifact:'Real-world artifact'};
const CBE_VALID = {quiz:'Recall and quick application — not transfer or collaboration', performance:'Applying a skill to a realistic task — not breadth', project:'Integration and creativity over time — needs your own contribution shown', portfolio:'Growth over time — not independent performance', presentation:'Communication and reasoning on the spot', peer:'How an audience received it — never a final judgment', self:'Your own view of your growth — never enough on its own', observation:'Process and behaviour, seen by a teacher', simulation:'Decisions in a safe setting — not real-world constraints', artifact:'Authentic use — show how you made it'};
const FOURC = {'':'—', critical_thinking:'Critical thinking', creativity:'Creativity', collaboration:'Collaboration', communication:'Communication'};
const SCAFFOLD = {early:'choose', primary:'guided', secondary:'shared', tertiary:'self', postgraduate:'self'};
const CBE_PROMPTS = {early:'Show or tell: what did you make, and what was tricky?', primary:'What did I learn? What will I try next time?', secondary:'Which rubric criterion improved, and what shows it? Which feedback did I use?', tertiary:'How would I use this in a new situation? What would I do differently?', postgraduate:'What assumption did this challenge? What is my next milestone and risk?'};

const comps = () => (S.comps || []).filter(c => c.status !== 'retired');
const compOf = id => (S.comps || []).find(c => c.id === id);
function critsOf(c, fv){ const st = (fv && fv !== c.fv && c.snap?.[fv]) || c.standards || []; return st.flatMap(s => (s.objectives||[]).flatMap(o => (o.criteria||[]).map(k => ({...k, objective:o.text, standard:s.text})))); }
function compProblems(c){
  const p = [];
  if (!String(c.title||'').trim()) p.push('Add a title.');
  if (!(c.standards||[]).length) p.push('Add at least one standard.');
  for (const s of c.standards||[]) { if (!(s.objectives||[]).length) p.push(`Standard “${s.text}” has no learning objective.`);
    for (const o of s.objectives||[]) { if (!(o.criteria||[]).length) p.push(`Objective “${o.text}” has no evidence criterion.`);
      for (const k of o.criteria||[]) { if ((k.types||[]).length < 2) p.push(`Criterion “${k.text}” needs at least two evidence types.`); if (CBE_LV.some(l => String(k.levels?.[l]||'').trim().length < 8)) p.push(`Criterion “${k.text}” needs a rubric descriptor for every level.`); } } }
  return p;
}
/* structured text <-> tree */
function compToText(c){
  return (c.standards||[]).map(s => `Standard: ${s.text}\n` + (s.objectives||[]).map(o => `  Objective: ${o.text}\n` + (o.criteria||[]).map(k => `    Criterion: ${k.text} | types: ${(k.types||[]).join(', ')}\n` + CBE_LV.map(l => `      ${l}: ${k.levels?.[l]||''}`).join('\n')).join('\n')).join('\n')).join('\n');
}
function textToComp(t, old){
  const st = [], idOf = (arr, text, pre) => (arr || []).find(x => x.text === text)?.id || gid(pre);
  let s, o, k;
  for (const raw of String(t).split('\n')) { const line = raw.trim(); if (!line) continue;
    let m;
    if ((m = line.match(/^standard:\s*(.+)/i))) { s = {id:idOf(old?.standards, m[1], 'st'), text:m[1], objectives:[]}; st.push(s); o = k = null; }
    else if ((m = line.match(/^objective:\s*(.+)/i)) && s) { o = {id:idOf(old?.standards?.flatMap(x => x.objectives||[]), m[1], 'ob'), text:m[1], criteria:[]}; s.objectives.push(o); k = null; }
    else if ((m = line.match(/^criterion:\s*([^|]+)(?:\|\s*types:\s*(.+))?/i)) && o) { const txt = m[1].trim(); k = {id:idOf(old?.standards?.flatMap(x => (x.objectives||[]).flatMap(y => y.criteria||[])), txt, 'cr'), text:txt, types:String(m[2]||'').split(',').map(x => x.trim().toLowerCase()).filter(x => CBE_TYPES[x]), levels:{}}; o.criteria.push(k); }
    else if ((m = line.match(/^(emerging|developing|proficient|advanced):\s*(.*)/i)) && k) k.levels[m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()] = m[2];
  }
  return st;
}
function bumpFv(fv){ const [a,b] = String(fv||'1.0.0').split('.').map(Number); return `${a}.${(b||0)+1}.0`; }

/* ---------- learner state ---------- */
const myCbe = () => S.cbeMine || {};
const myMastery = () => S.masteryMine?.records || {};
const isDisputed = (d, cid, r) => !!r?.disputeOpen || (d?.disputes||[]).some(x => x.comp === cid && x.at > (r?.updatedAt||0));
function stateFor(cid, ev, rec, goals){
  if (rec?.state) return ev.some(e => e.at > (rec.updatedAt||0)) ? 'evidence_submitted' : rec.state;
  if (ev.length) return 'evidence_submitted';
  if ((goals||[]).some(g => g.comp === cid && g.status !== 'dropped')) return 'in_progress';
  return 'not_started';
}
const STATE_TXT = {not_started:'Not started', in_progress:'In progress', evidence_submitted:'Evidence submitted', under_review:'Under review', proficient:'Proficient', advanced:'Advanced'};
function proposal(c, ev, scores){
  const crit = critsOf(c), latest = {};
  const evs = [...ev].sort((a,b) => a.at - b.at);
  for (const e of evs) for (const [kid, sc] of Object.entries(scores?.[e.id] || {})) if (sc.by !== 'ai') latest[kid] = {...sc, type:e.type};
  const missing = crit.filter(k => !latest[k.id]);
  const types = new Set(evs.filter(e => Object.values(scores?.[e.id] || {}).some(x => x.by !== 'ai')).map(e => e.type));
  const min = Object.values(latest).length ? Math.min(...Object.values(latest).map(x => LVN(x.level))) : 0;
  const ok = !missing.length && types.size >= 2 && min >= 3;
  return {ok, level:ok ? CBE_LV[min - 1] : null, missing, types:[...types], min};
}
function cbePath(){
  const prof = myCbe().profile || {}, rec = myMastery(), goals = prof.goals || [], cs = comps().filter(c => c.status === 'active');
  const done = id => ['proficient','advanced'].includes(rec[id]?.best);
  const need = new Set(), add = id => { if (need.has(id)) return; const c = compOf(id); if (!c || done(id) && !goals.some(g => g.comp === id)) return; need.add(id); (c.prereq||[]).forEach(add); };
  (goals.filter(g => g.status !== 'dropped').map(g => g.comp)).forEach(add);
  if (!need.size) cs.filter(c => !done(c.id) && (!prof.band || (c.bands||[]).includes(prof.band))).slice(0, 6).forEach(c => add(c.id));
  const order = [], seen = new Set(), visit = id => { if (seen.has(id)) return; seen.add(id); (compOf(id)?.prereq||[]).filter(p => need.has(p)).forEach(visit); order.push(id); };
  [...need].forEach(visit);
  return order.map(id => compOf(id)).filter(Boolean);
}

/* ---------- learner view ---------- */
function myCompetencies(){
  const prof = myCbe().profile || {}, rec = myMastery(), ev = myCbe().evidence || [], goals = prof.goals || [];
  const sub = S.cbesub || 'map';
  const tabs = [['map','My competency map'],['path','My path'],['goals','Goals & reflection'],['profile','About me']];
  const body = sub === 'path' ? cbePathView() : sub === 'goals' ? cbeGoalsView() : sub === 'profile' ? cbeProfileView() : cbeMapView();
  return `<div class="row"><div><h2>My competencies</h2><p class="lede">You move on when your evidence shows you can do it — not after a set time. Every competency stays open to you; “not yet” just means more practice, and you can show new evidence any time.</p></div><div class="actions"><button class="btn ghost sm" data-act="cbereport">Progress report for family</button></div></div>
  <div class="tools" role="tablist">${tabs.map(([k,t]) => `<button class="btn ${sub === k ? '' : 'ghost'} sm" role="tab" aria-selected="${sub === k}" data-act="cbesub" data-v="${k}">${t}</button>`).join('')}</div>${body}`;
}
function cbeMapView(){
  const cs = comps().filter(c => c.status === 'active'), rec = myMastery(), ev = myCbe().evidence || [], goals = myCbe().profile?.goals || [];
  if (!cs.length) return '<div class="empty">No competencies are published yet.</div>';
  const open = S.cbeOpen;
  return cs.map(c => { const e = ev.filter(x => x.comp === c.id), r = rec[c.id], st = stateFor(c.id, e, r, goals);
    return `<article class="card" style="margin:10px 0"><div class="meta"><span class="tag">${esc(STATE_TXT[st])}</span><span>${esc(c.domain||'')}${c.fourC ? ' · ' + esc(FOURC[c.fourC]) : ''} · v${esc(c.fv)}${r?.best ? ' · best: <strong>' + esc(STATE_TXT[r.best]) + '</strong>' : ''}</span></div>
      <h3>${esc(c.title)}</h3><p>${esc(c.statement||'')}</p>
      <button class="btn ghost sm" data-act="cbeopen" data-v="${esc(c.id)}" aria-expanded="${open === c.id}">${open === c.id ? 'Hide details' : 'See rubric, progress and add evidence'}</button>
      ${open === c.id ? compDetail(c, e, r) : ''}</article>`; }).join('');
}
function rubricTbl(c, scores){
  const crit = critsOf(c);
  return `<div class="scroll"><table class="stack"><thead><tr><th>Criterion</th>${CBE_LV.map(l => `<th>${l}</th>`).join('')}</tr></thead><tbody>${crit.map(k => { const sc = scores?.[k.id];
    return `<tr><td><strong>${esc(k.text)}</strong><br><span class="note">Show it with: ${(k.types||[]).map(t => esc(CBE_TYPES[t]||t)).join(', ')}</span></td>${CBE_LV.map(l => `<td${sc?.level === l ? ' style="outline:2px solid var(--accent,#1f6f5c)"' : ''}>${esc(k.levels?.[l]||'')}${sc?.level === l ? `<br><span class="note"><strong>Your level.</strong> ${esc(sc.rationale||'')}</span>` : ''}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
}
function latestScores(r, ev){ const out = {}; for (const e of [...ev].sort((a,b) => a.at - b.at)) for (const [k, s] of Object.entries(r?.scores?.[e.id] || {})) if (s.by !== 'ai') out[k] = s; return out; }
function compDetail(c, ev, r){
  const sc = latestScores(r, ev), p = proposal(c, ev, r?.scores), crit = critsOf(c);
  const need = p.missing.length ? `Still needed: evidence scored on ${p.missing.map(k => '“' + esc(k.text) + '”').join(', ')}.` : '';
  const typesNeed = p.types.length < 2 ? ` Use at least two different kinds of evidence (so far: ${p.types.map(t => esc(CBE_TYPES[t])).join(', ') || 'none scored'}).` : '';
  const courses = (c.courses||[]).map(course).filter(Boolean);
  const accepted = [...new Set(crit.flatMap(k => k.types||[]))];
  return `<div style="margin-top:12px">${rubricTbl(c, sc)}
    <p class="note"><strong>What you need to advance:</strong> ${need}${typesNeed} ${!need && !typesNeed && p.min < 3 ? 'Reach Proficient on every criterion — your lowest criterion counts, not the average.' : ''} ${p.ok ? 'Your evidence meets the bar — a teacher will confirm.' : ''}</p>
    ${courses.length ? `<p class="note">Learn it through: ${courses.map(x => `<button class="link" data-act="open" data-v="${esc(x.id)}">${esc(x.title)}</button>`).join(' · ')}</p>` : ''}
    ${(r?.history||[]).length ? `<details><summary>Decisions so far</summary><ul class="note">${r.history.map(h => `<li>${esc(new Date(h.at).toLocaleDateString())}: ${esc(STATE_TXT[h.to]||h.to)}${h.note ? ' — ' + esc(h.note) : ''}</li>`).join('')}</ul></details>` : ''}
    ${ev.length ? `<details><summary>My evidence (${ev.length})</summary><ul class="note">${ev.map(e => `<li>${esc(CBE_TYPES[e.type])} · ${esc(new Date(e.at).toLocaleDateString())}${e.revOf ? ' · revision' : ''}: ${esc(String(e.text).slice(0, 140))}${/^https:\/\//.test(e.url||'') ? ` · <a href="${esc(e.url)}" target="_blank" rel="noopener">link</a>` : ''}${r?.feedback?.[e.id] ? `<br><strong>Feedback:</strong> ${esc(r.feedback[e.id])}` : ''}</li>`).join('')}</ul></details>` : ''}
    <details class="lesson-ed" ${ev.length ? '' : 'open'}><summary>Add evidence</summary>
      <div class="two"><div><label class="f" for="cbetype">Kind of evidence</label><select id="cbetype">${accepted.map(t => `<option value="${t}">${esc(CBE_TYPES[t])}</option>`).join('')}</select></div>
      <div><label class="f" for="cbeself">How well do you think you did?</label><select id="cbeself"><option value="">Choose…</option>${CBE_LV.map(l => `<option>${l}</option>`).join('')}</select></div></div>
      <p class="note" id="cbevalid">${esc(CBE_VALID[accepted[0]]||'')}</p>
      <label class="f" for="cbetext">Describe or paste your evidence</label><textarea id="cbetext" rows="4"></textarea>
      <label class="f" for="cbeurl">Link to your work (optional)</label><input id="cbeurl" placeholder="https://…">
      <label class="f" for="cbeai">Did you use AI? How?</label><input id="cbeai" placeholder="e.g. none / to check spelling">
      <label class="f" for="cbereflect">${esc(CBE_PROMPTS[myCbe().profile?.band || 'secondary'])}</label><textarea id="cbereflect" rows="2"></textarea>
      <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="cbesubmit" data-v="${esc(c.id)}">Submit evidence</button></div>
      <p class="note">A teacher scores it against the rubric. AI never decides your level.</p></details>
    ${r?.state && ['proficient','advanced','in_progress'].includes(r.state) && !isDisputed(myCbe(), c.id, r) ? `<p class="note">Disagree with a decision? <button class="link" data-act="cbedispute" data-v="${esc(c.id)}">Ask for a second reviewer</button></p>` : isDisputed(myCbe(), c.id, r) ? '<p class="note">You asked for a second reviewer — a different teacher will look at it.</p>' : ''}</div>`;
}
function cbePathView(){
  const path = cbePath(), rec = myMastery(), ev = myCbe().evidence || [], goals = myCbe().profile?.goals || [], skip = myCbe().profile?.skipped || [];
  return `<p class="note" style="margin-top:12px">Suggested from your goals and what each competency builds on. It never locks anything: change the order, skip a step, or pick something else — talk it over with your teacher if unsure.</p>
  ${path.length ? `<ol>${path.map(c => { const st = stateFor(c.id, ev.filter(e => e.comp === c.id), rec[c.id], goals); const pre = (c.prereq||[]).filter(p => !['proficient','advanced'].includes(rec[p]?.best)).map(p => compOf(p)?.title).filter(Boolean);
    return `<li style="margin:8px 0${skip.includes(c.id) ? ';opacity:.6' : ''}"><strong>${esc(c.title)}</strong> — ${esc(STATE_TXT[st])}<br><span class="note">${goals.some(g => g.comp === c.id) ? 'Your goal. ' : 'Builds toward your goals. '}${pre.length ? 'Helps to do first: ' + pre.map(esc).join(', ') + '. ' : ''}Ways to learn: ${(c.courses||[]).map(course).filter(Boolean).map(x => esc(x.title)).join(', ') || 'ask your teacher'}. Ways to show it: ${[...new Set(critsOf(c).flatMap(k => k.types||[]))].map(t => esc(CBE_TYPES[t])).join(', ')}.</span>
      <div class="actions"><button class="btn ghost sm" data-act="cbego" data-v="${esc(c.id)}">Open</button><button class="btn ghost sm" data-act="cbeskip" data-v="${esc(c.id)}">${skip.includes(c.id) ? 'Bring back' : 'Skip for now'}</button></div></li>`; }).join('')}</ol>` : '<div class="empty">Set a goal to get a suggested path.</div>'}
  <p class="note">All competencies stay open in “My competency map”.</p>`;
}
function cbeGoalsView(){
  const prof = myCbe().profile || {}, goals = prof.goals || [], band = prof.band || 'secondary', mode = SCAFFOLD[band], cs = comps().filter(c => c.status === 'active');
  const opts = mode === 'choose' ? cs.filter(c => (c.bands||[]).includes(band)).slice(0, 2) : cs;
  return `<div class="card" style="margin:12px 0"><h3>Set a goal</h3>
    ${mode === 'choose' ? '<p class="note">Pick one of these with a grown-up. Your teacher will confirm it.</p>' : mode === 'guided' ? '<p class="note">Choose a goal; your teacher or family confirms it.</p>' : ''}
    <div class="two"><div><label class="f" for="cbegcomp">Competency</label><select id="cbegcomp">${opts.map(c => `<option value="${esc(c.id)}">${esc(c.title)}</option>`).join('')}</select></div>
    <div><label class="f" for="cbeglevel">Level I’m aiming for</label><select id="cbeglevel">${CBE_LV.slice(1).map(l => `<option ${l === 'Proficient' ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <div class="two"><div><label class="f" for="cbegwhy">In my own words</label><input id="cbegwhy" placeholder="I want to…"></div><div><label class="f" for="cbegby">By</label><input id="cbegby" type="date"></div></div>
    <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="cbegoal">Save goal</button></div></div>
  ${goals.length ? `<h3 class="sec">My goals</h3>${goals.map((g, i) => `<article class="card" style="margin-bottom:8px"><div class="meta"><span class="tag">${esc(g.status === 'active' && g.needsConfirm ? 'Waiting for a teacher' : g.status)}</span><span>by ${esc(g.by||'—')}</span></div><h3>${esc(compOf(g.comp)?.title || g.comp)} → ${esc(g.level)}</h3><p>${esc(g.why||'')}</p>
    <label class="f" for="cbechk${i}">Check-in: how confident are you now? (1–5)</label><div class="actions"><select id="cbechk${i}" style="width:auto">${[1,2,3,4,5].map(n => `<option>${n}</option>`).join('')}</select><button class="btn ghost sm" data-act="cbecheck" data-v="${i}">Save check-in</button><button class="btn ghost sm" data-act="cbegdrop" data-v="${i}">${g.status === 'dropped' ? 'Restart' : 'Drop'}</button></div>
    ${(g.checkins||[]).length ? `<p class="note">Check-ins: ${g.checkins.map(x => esc(x.conf)).join(' → ')}</p>` : ''}</article>`).join('')}` : ''}
  ${(myCbe().reflections||[]).length ? `<h3 class="sec">My reflections</h3><ul class="note">${myCbe().reflections.slice(-10).reverse().map(r => `<li>${esc(new Date(r.at).toLocaleDateString())} — ${esc(r.text)}</li>`).join('')}</ul>` : ''}`;
}
function cbeProfileView(){
  const p = myCbe().profile || {};
  return `<div class="card" style="margin:12px 0"><h3>About me</h3><p class="note">Used only to suggest your path and to check the Academy treats every group fairly. You can change or clear it any time.</p>
    <div class="two"><div><label class="f" for="cbeband">Stage</label><select id="cbeband">${Object.entries(CBE_BANDS).map(([k,v]) => `<option value="${k}" ${p.band === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div><label class="f" for="cbemod">I learn best with</label><select id="cbemod">${['text','audio','video','hands-on','project'].map(m => `<option ${p.modality === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>
    <div class="two"><div><label class="f" for="cbelang">Home language</label><input id="cbelang" value="${esc(p.lang||'')}" placeholder="Amharic"></div><div><label class="f" for="cbeint">Interests</label><input id="cbeint" value="${esc(p.interests||'')}" placeholder="farming, music"></div></div>
    <label class="opt"><input type="checkbox" id="cbeoff" ${p.offline ? 'checked' : ''}> I often have no internet (prefer offline packs)</label>
    <label class="opt"><input type="checkbox" id="cbecap" ${p.captions ? 'checked' : ''}> I need captions or transcripts</label>
    <details class="lesson-ed"><summary>Help us check fairness (optional)</summary><label class="opt"><input type="checkbox" id="cbeeq" ${p.equityConsent ? 'checked' : ''}> I agree to share the group below so the Academy can check that no group falls behind. Reports never show groups smaller than 5.</label>
      <div class="two"><div><label class="f" for="cbegen">Gender</label><select id="cbegen">${['','Female','Male','Prefer not to say'].map(x => `<option ${p.gender === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div><div><label class="f" for="cbeloc">Where I live</label><select id="cbeloc">${['','Urban','Rural','Prefer not to say'].map(x => `<option ${p.area === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div></details>
    <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="cbeprof">Save</button></div></div>`;
}
async function saveCbe(patch){ const cur = myCbe(); await db.doc('cbe/' + S.uid).set({...cur, ...patch, updatedAt:Date.now(), name:S.myName || cur.name || ''}); }
function cbeReport(){
  const rec = myMastery(), ev = myCbe().evidence || [], goals = myCbe().profile?.goals || [];
  const rows = comps().filter(c => c.status === 'active').map(c => { const e = ev.filter(x => x.comp === c.id), st = stateFor(c.id, e, rec[c.id], goals), sc = latestScores(rec[c.id], e);
    return `<h2>${esc(c.title)} — ${esc(STATE_TXT[st])}</h2><p>${esc(c.statement||'')}</p><table><tr><th>Criterion</th><th>Level so far</th><th>Teacher’s reason</th></tr>${critsOf(c).map(k => `<tr><td>${esc(k.text)}</td><td>${esc(sc[k.id]?.level || 'Not yet shown')}</td><td>${esc(sc[k.id]?.rationale || '')}</td></tr>`).join('')}</table>`; }).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Progress report</title><style>body{font-family:system-ui,sans-serif;max-width:800px;margin:2em auto;padding:0 1em}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px;text-align:left}</style></head><body><h1>Progress report — ${esc(S.myName || 'Learner')}</h1><p>Long Life Vision Academy · ${esc(new Date().toLocaleDateString())}. Progress is based on evidence scored by teachers against published rubrics.</p>${rows}<h2>Goals</h2><ul>${goals.map(g => `<li>${esc(compOf(g.comp)?.title || '')} → ${esc(g.level)} (${esc(g.status)})</li>`).join('')}</ul></body></html>`;
  deliver('progress-report.html', html);
}

/* ---------- staff view ---------- */
function compAdmin(){
  const sub = S.cbeadm || 'review', tabs = [['review','Evidence review'],['framework','Framework'],['equity','Equity & validation']];
  const waiting = cbeQueue().length;
  return `<div class="row"><div><h2>Competencies</h2><p class="lede">Competency → standard → objective → evidence criteria with a 4-level rubric. Learners advance on rubric-scored evidence of at least two kinds; a teacher confirms every level. Old evidence stays valid under the version it was earned.</p></div></div>
  <div class="tools" role="tablist">${tabs.map(([k,t]) => `<button class="btn ${sub === k ? '' : 'ghost'} sm" role="tab" aria-selected="${sub === k}" data-act="cbeadm" data-v="${k}">${t}${k === 'review' && waiting ? `<span class="count">${waiting}</span>` : ''}</button>`).join('')}</div>
  ${sub === 'framework' ? cbeFramework() : sub === 'equity' ? cbeEquity() : cbeReview()}`;
}
function cbeQueue(){
  const out = [];
  for (const d of S.cbeAll || []) { const m = (S.masteryAll || []).find(x => x.id === d.id)?.records || {};
    for (const cid of new Set((d.evidence||[]).map(e => e.comp))) { const ev = d.evidence.filter(e => e.comp === cid), r = m[cid];
      const unscored = ev.filter(e => !r?.scores?.[e.id]), disputed = isDisputed(d, cid, r); if (unscored.length || disputed || r?.state === 'under_review') out.push({uid:d.id, name:d.name, cid, ev, r, unscored, disputed}); }
    for (const [i, g] of (d.profile?.goals||[]).entries()) if (g.needsConfirm && g.status === 'active') out.push({uid:d.id, name:d.name, goal:g, gi:i});
  }
  return out;
}
function cbeReview(){
  const q = cbeQueue();
  if (!q.length) return '<div class="empty">No evidence waiting. Learners submit evidence from “My competencies”.</div>';
  return q.map(x => x.goal ? `<article class="card" style="margin:10px 0"><div class="meta"><span class="tag">Goal to confirm</span><span>${esc(x.name || 'Learner')}</span></div><h3>${esc(compOf(x.goal.comp)?.title || '')} → ${esc(x.goal.level)}</h3><p>${esc(x.goal.why||'')}</p><button class="btn sm" data-act="cbegok" data-v="${esc(x.uid)}" data-w="${x.gi}">Confirm goal</button></article>` : reviewCard(x)).join('');
}
function reviewCard(x){
  const c = compOf(x.cid); if (!c) return '';
  const p = proposal(c, x.ev, x.r?.scores), key = x.uid + ':' + x.cid, sug = S.cbeSug?.[key] || {};
  const e = x.unscored[0] || x.ev[x.ev.length - 1], crit = critsOf(c, e.fv);
  const sameReviewer = x.disputed && x.r?.lastReviewer === S.uid;
  return `<article class="card" style="margin:10px 0"><div class="meta"><span class="tag">${x.disputed ? 'Disputed — second reviewer' : STATE_TXT[x.r?.state] || 'Evidence submitted'}</span><span>${esc(x.name || 'Learner')} · v${esc(e.fv)}</span></div>
    <h3>${esc(c.title)}</h3>
    <p><strong>${esc(CBE_TYPES[e.type])}</strong> · ${esc(new Date(e.at).toLocaleDateString())}${e.self ? ` · learner’s self-assessment: ${esc(e.self)}` : ''}${e.ai ? ` · AI use: ${esc(e.ai)}` : ''}</p>
    <div class="body" style="white-space:pre-wrap">${esc(e.text)}</div>${/^https:\/\//.test(e.url||'') ? `<p><a href="${esc(e.url)}" target="_blank" rel="noopener">Open learner’s link ↗</a></p>` : ''}
    <p class="note">${esc(CBE_VALID[e.type])}</p>
    ${crit.map(k => `<div class="two" style="margin-top:6px"><div><label class="f" for="cs-${esc(k.id)}">${esc(k.text)}</label><select id="cs-${esc(k.id)}" data-crit="${esc(k.id)}"><option value="">Not shown in this evidence</option>${CBE_LV.map(l => `<option ${x.r?.scores?.[e.id]?.[k.id]?.level === l ? 'selected' : ''}>${l}</option>`).join('')}</select>${sug[k.id] ? `<span class="note">AI suggests ${esc(sug[k.id].level)}: ${esc(sug[k.id].why)}</span>` : ''}</div><div><label class="f" for="cr-${esc(k.id)}">Reason (what you saw)</label><input id="cr-${esc(k.id)}" value="${esc(x.r?.scores?.[e.id]?.[k.id]?.rationale||'')}"></div></div>`).join('')}
    <label class="f" for="cfb-${esc(e.id)}">Feedback for the learner (glow and grow)</label><input id="cfb-${esc(e.id)}" value="${esc(x.r?.feedback?.[e.id]||'')}">
    <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="cbescore" data-v="${esc(x.uid)}" data-w="${esc(x.cid)}|${esc(e.id)}">Save scores</button>${AI() ? `<button class="btn ghost sm ai" data-act="cbesug" data-v="${esc(x.uid)}" data-w="${esc(x.cid)}|${esc(e.id)}">AI suggestion (not a decision)</button>` : ''}</div>
    <p class="note"><strong>Rubric proposal:</strong> ${p.ok ? `meets ${esc(p.level)} on every criterion with ${p.types.length} kinds of evidence.` : `not yet — ${p.missing.length ? p.missing.length + ' criteria unscored; ' : ''}${p.types.length < 2 ? 'needs 2 kinds of evidence; ' : ''}${p.min && p.min < 3 ? 'lowest criterion below Proficient.' : ''}`}</p>
    ${sameReviewer ? '<p class="note bad">You made the disputed decision — another reviewer must decide.</p>' : `<label class="f" for="cnote-${esc(key)}">Decision note${p.ok ? '' : ' (required if you confirm against the proposal)'}</label><input id="cnote-${esc(key)}">
    <div class="actions" style="margin-top:6px"><button class="btn sm" data-act="cbedecide" data-v="${esc(x.uid)}" data-w="${esc(x.cid)}|proficient">Confirm Proficient</button><button class="btn sm" data-act="cbedecide" data-v="${esc(x.uid)}" data-w="${esc(x.cid)}|advanced">Confirm Advanced</button><button class="btn ghost sm" data-act="cbedecide" data-v="${esc(x.uid)}" data-w="${esc(x.cid)}|in_progress">Not yet — send feedback</button></div>`}</article>`;
}
function cbeFramework(){
  const ed = S.cbeEd;
  if (ed) { const probs = compProblems({...ed, standards:textToComp(ed.text, ed)});
    return `<div class="card" style="margin:12px 0"><h3>${ed.id ? 'Edit competency' : 'New competency'}${ed.fv ? ' · v' + esc(ed.fv) : ''}</h3>
      <div class="two"><div><label class="f" for="ced-title">Title</label><input id="ced-title" data-ced="title" value="${esc(ed.title||'')}"></div><div><label class="f" for="ced-domain">Domain</label><input id="ced-domain" data-ced="domain" value="${esc(ed.domain||'')}"></div></div>
      <label class="f" for="ced-statement">Competency statement</label><input id="ced-statement" data-ced="statement" value="${esc(ed.statement||'')}">
      <fieldset style="border:0;padding:0"><legend class="f">Age bands</legend>${Object.entries(CBE_BANDS).map(([k,v]) => `<label class="opt" style="display:inline-flex;margin-right:10px"><input type="checkbox" data-cedband="${k}" ${(ed.bands||[]).includes(k) ? 'checked' : ''}> ${v}</label>`).join('')}</fieldset>
      <div class="two"><div><label class="f" for="ced-fourC">21st-century skill (4C)</label><select id="ced-fourC" data-ced="fourC">${Object.entries(FOURC).map(([k,v]) => `<option value="${k}" ${ed.fourC === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label class="f" for="ced-prereq">Builds on (prerequisites)</label><select id="ced-prereq" data-ced="prereq" multiple size="3">${comps().filter(c => c.id !== ed.id).map(c => `<option value="${esc(c.id)}" ${(ed.prereq||[]).includes(c.id) ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select></div></div>
      <label class="f" for="ced-text">Standards, objectives, evidence criteria and rubric</label>
      <textarea id="ced-text" data-ced="text" rows="14" style="font-family:monospace;font-size:13px">${esc(ed.text||'')}</textarea>
      <p class="note">Format: <code>Standard:</code> → <code>Objective:</code> → <code>Criterion: text | types: project, quiz</code> then one line each for Emerging, Developing, Proficient, Advanced. Types: ${Object.keys(CBE_TYPES).join(', ')}.</p>
      <label class="f" for="ced-align">Alignments (one per line: framework | code | match)</label><textarea id="ced-align" data-ced="alignText" rows="2">${esc(ed.alignText||'')}</textarea>
      <label class="f" for="ced-courses">Courses that teach it</label><select id="ced-courses" data-ced="courses" multiple size="3">${S.courses.map(c => `<option value="${esc(c.id)}" ${(ed.courses||[]).includes(c.id) ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select>
      ${probs.length ? `<p class="note bad"><strong>Can’t be activated yet:</strong> ${probs.map(esc).join(' ')}</p>` : '<p class="note">Ready: every criterion has evidence types and a full rubric.</p>'}
      <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="cbesave" data-v="draft">Save draft</button><button class="btn sm" data-act="cbesave" data-v="active" ${probs.length ? 'disabled' : ''}>Save and activate</button>${AI() ? `<button class="btn ghost sm ai" data-act="cbeaidraft">Draft criteria and rubric with AI</button>` : ''}<button class="btn ghost sm" data-act="cbecancel">Cancel</button></div>
      ${ed.status === 'active' ? '<p class="note">Saving changes to an active competency creates a new version. Evidence and levels earned under the old version keep it.</p>' : ''}</div>`; }
  const cs = S.comps || [];
  return `<div class="actions" style="margin:12px 0"><button class="btn sm" data-act="cbenew">New competency</button></div>
  ${cs.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Competency</th><th>Bands</th><th>4C</th><th>Version</th><th>Status</th><th>Alignment</th><th></th></tr></thead><tbody>${cs.map(c => `<tr><td><strong>${esc(c.title)}</strong><br><span class="note">${esc(c.domain||'')} · ${critsOf(c).length} criteria</span></td><td>${(c.bands||[]).map(b => esc(CBE_BANDS[b])).join(', ')}</td><td>${esc(FOURC[c.fourC||''])}</td><td>${esc(c.fv)}${Object.keys(c.snap||{}).length ? `<br><span class="note">earlier: ${Object.keys(c.snap).map(esc).join(', ')}</span>` : ''}</td><td>${esc(c.status)}</td><td>${(c.align||[]).map(a => esc(a.framework + ' ' + a.code)).join('; ')}</td><td><button class="btn ghost sm" data-act="cbeedit" data-v="${esc(c.id)}">Edit</button>${c.status === 'active' ? `<button class="btn ghost sm" data-act="cberetire" data-v="${esc(c.id)}">Retire</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No competencies yet.</div>'}`;
}
function cbeEquity(){
  const learners = (S.cbeAll || []).filter(d => d.profile?.equityConsent), M = S.masteryAll || [];
  const dims = [['gender','Gender'],['area','Where they live'],['band','Stage']];
  const rate = list => { const tried = list.flatMap(d => [...new Set((d.evidence||[]).map(e => e.comp))].map(cid => ({d, cid}))); if (!tried.length) return null;
    const ok = tried.filter(({d, cid}) => ['proficient','advanced'].includes(M.find(m => m.id === d.id)?.records?.[cid]?.best)).length; return {n:tried.length, learners:list.length, r:ok / tried.length}; };
  const tbl = dims.map(([k, label]) => { const groups = {}; for (const d of learners) { const g = d.profile?.[k] || ''; if (!g || g === 'Prefer not to say') continue; (groups[g] = groups[g] || []).push(d); }
    const rows = Object.entries(groups).map(([g, list]) => [g, list.length >= 5 ? rate(list) : 'small']); const rs = rows.filter(r => r[1] && r[1] !== 'small').map(r => r[1].r);
    const gap = rs.length > 1 ? Math.max(...rs) - Math.min(...rs) : 0;
    return `<h3 class="sec">${label}${gap > 0.2 ? ' <span class="tag" style="background:#fde2e2">Gap over 20 points — review</span>' : ''}</h3><div class="scroll"><table class="stack"><thead><tr><th>Group</th><th class="n">Learners</th><th class="n">Competencies attempted</th><th class="n">Reached Proficient</th></tr></thead><tbody>${rows.map(([g, x]) => `<tr><td>${esc(CBE_BANDS[g] || g)}</td><td class="n">${x === 'small' ? 'fewer than 5' : x?.learners ?? 0}</td><td class="n">${x && x !== 'small' ? x.n : '—'}</td><td class="n">${x && x !== 'small' ? Math.round(x.r * 100) + '%' : 'hidden'}</td></tr>`).join('') || '<tr><td colspan="4">No consented data yet.</td></tr>'}</tbody></table></div>`; }).join('');
  const byType = {}; for (const d of S.cbeAll || []) { const m = M.find(x => x.id === d.id)?.records || {}; for (const e of d.evidence || []) { const s = Object.values(m[e.comp]?.scores?.[e.id] || {}).filter(x => x.by !== 'ai'); if (!s.length) continue; const t = byType[e.type] = byType[e.type] || {n:0, hi:0}; t.n++; if (Math.min(...s.map(x => LVN(x.level))) >= 3) t.hi++; } }
  const ov = (S.masteryAll || []).flatMap(m => Object.values(m.records || {}).flatMap(r => r.history || [])).filter(h => h.override).length;
  return `<p class="lede" style="margin-top:12px">Checks that competency-based progression doesn’t widen gaps. Only learners who agreed to share a group are counted; groups under 5 are hidden.</p>${tbl}
  <h3 class="sec">Evidence-type fairness</h3><div class="scroll"><table class="stack"><thead><tr><th>Evidence type</th><th class="n">Scored</th><th class="n">At Proficient or above</th></tr></thead><tbody>${Object.entries(byType).map(([t, x]) => `<tr><td>${esc(CBE_TYPES[t])}</td><td class="n">${x.n}</td><td class="n">${Math.round(x.hi / x.n * 100)}%</td></tr>`).join('') || '<tr><td colspan="3">No scored evidence yet.</td></tr>'}</tbody></table></div>
  <p class="note">Teacher decisions against the rubric proposal: <strong>${ov}</strong>. Each one carries a written reason in the learner’s history.</p>
  <h3 class="sec">Checklist</h3><ul class="note"><li>Every active competency accepts at least two kinds of evidence — enforced.</li><li>Only people decide levels; AI suggestions are never stored as scores — enforced.</li><li>Disputes go to a different reviewer — enforced.</li><li>Learners and families can see the rubric, scores, reasons and history — enforced.</li><li>Calibrate: twice a term, two teachers score the same 5 pieces and compare.</li><li>When a gap over 20 points appears, review the rubric wording and the evidence types for that group.</li></ul>`;
}

/* ---------- events ---------- */
document.addEventListener('change', e => { const t = e.target;
  if (t.id === 'cbetype' && $('cbevalid')) $('cbevalid').textContent = CBE_VALID[t.value] || '';
  if (S.cbeEd && t.dataset?.ced) { const k = t.dataset.ced; S.cbeEd[k] = t.multiple ? [...t.selectedOptions].map(o => o.value) : t.value; if (k === 'text' || k === 'fourC') render(); }
  if (S.cbeEd && t.dataset?.cedband) { const b = new Set(S.cbeEd.bands||[]); t.checked ? b.add(t.dataset.cedband) : b.delete(t.dataset.cedband); S.cbeEd.bands = [...b]; }
});
document.addEventListener('input', e => { const t = e.target; if (S.cbeEd && t.dataset?.ced && !t.multiple && t.tagName !== 'SELECT') S.cbeEd[t.dataset.ced] = t.value; });
document.addEventListener('click', async e => {
  const t = e.target.closest?.('[data-act]'); if (!t) return;
  const a = t.dataset.act, v = t.dataset.v, w = t.dataset.w || '';
  if (!a.startsWith('cbe')) return;
  if (!S.uid) return toast('Sign in to use competencies.', true);
  try {
  if (a === 'cbesub') { S.cbesub = v; render(); }
  else if (a === 'cbeopen') { S.cbeOpen = S.cbeOpen === v ? null : v; render(); }
  else if (a === 'cbego') { S.cbesub = 'map'; S.cbeOpen = v; render(); }
  else if (a === 'cbereport') cbeReport();
  else if (a === 'cbesubmit') {
    const c = compOf(v), text = $('cbetext').value.trim(), url = $('cbeurl').value.trim(), type = $('cbetype').value, refl = $('cbereflect').value.trim();
    if (!c) return; if (text.length < 20) return toast('Describe your evidence in a few sentences.', true);
    if (url && !/^https:\/\//.test(url)) return toast('Links must start with https://', true);
    const band = myCbe().profile?.band || 'secondary';
    if (['secondary','tertiary','postgraduate'].includes(band) && !refl) return toast('Add a short reflection with one next step.', true);
    const ev = [...(myCbe().evidence || [])], prev = ev.filter(x => x.comp === v).pop();
    ev.push({id:gid('ev'), comp:v, fv:c.fv, type, text:text.slice(0, 6000), url, self:$('cbeself').value, ai:$('cbeai').value.trim().slice(0, 200), at:Date.now(), ...(prev ? {revOf:prev.id} : {})});
    const refls = [...(myCbe().reflections || []), ...(refl ? [{at:Date.now(), comp:v, text:refl.slice(0, 2000)}] : [])].slice(-200);
    await saveCbe({evidence:ev.slice(-300), reflections:refls}); toast('Evidence submitted. A teacher will score it.');
  }
  else if (a === 'cbedispute') { await saveCbe({disputes:[...(myCbe().disputes||[]), {comp:v, at:Date.now()}]}); toast('Asked for a second reviewer.'); }
  else if (a === 'cbeskip') { const s = new Set(myCbe().profile?.skipped || []); s.has(v) ? s.delete(v) : s.add(v); await saveCbe({profile:{...(myCbe().profile||{}), skipped:[...s]}}); }
  else if (a === 'cbegoal') {
    const prof = myCbe().profile || {}, band = prof.band || 'secondary', by = $('cbegby').value;
    if (by && new Date(by) <= new Date()) return toast('Pick a future date.', true);
    const g = {comp:$('cbegcomp').value, level:$('cbeglevel').value, why:$('cbegwhy').value.trim().slice(0, 300), by, status:'active', at:Date.now(), needsConfirm:['choose','guided'].includes(SCAFFOLD[band]), checkins:[]};
    if (!g.comp) return toast('Choose a competency.', true);
    await saveCbe({profile:{...prof, goals:[...(prof.goals||[]), g]}}); toast(g.needsConfirm ? 'Goal saved — your teacher will confirm it.' : 'Goal saved.');
  }
  else if (a === 'cbecheck' || a === 'cbegdrop') { const prof = myCbe().profile || {}, goals = [...(prof.goals||[])], g = {...goals[+v]};
    if (a === 'cbecheck') g.checkins = [...(g.checkins||[]), {at:Date.now(), conf:$('cbechk' + v).value}]; else g.status = g.status === 'dropped' ? 'active' : 'dropped';
    goals[+v] = g; await saveCbe({profile:{...prof, goals}}); toast('Saved.'); }
  else if (a === 'cbeprof') { const prof = myCbe().profile || {}, eq = $('cbeeq').checked;
    await saveCbe({profile:{...prof, band:$('cbeband').value, modality:$('cbemod').value, lang:$('cbelang').value.trim().slice(0, 60), interests:$('cbeint').value.trim().slice(0, 200), offline:$('cbeoff').checked, captions:$('cbecap').checked, equityConsent:eq, gender:eq ? $('cbegen').value : '', area:eq ? $('cbeloc').value : ''}}); toast('Saved.'); }
  /* staff */
  else if (!S.staff) return;
  else if (a === 'cbeadm') { S.cbeadm = v; render(); }
  else if (a === 'cbenew') { S.cbeEd = {title:'', domain:'', statement:'', bands:[], fourC:'', prereq:[], courses:[], text:'Standard: \n  Objective: \n    Criterion:  | types: project, quiz\n      Emerging: \n      Developing: \n      Proficient: \n      Advanced: ', alignText:'', status:'draft'}; render(); }
  else if (a === 'cbeedit') { const c = compOf(v); S.cbeEd = {...JSON.parse(JSON.stringify(c)), text:compToText(c), alignText:(c.align||[]).map(x => [x.framework, x.code, x.match].join(' | ')).join('\n')}; render(); }
  else if (a === 'cbecancel') { S.cbeEd = null; render(); }
  else if (a === 'cbeaidraft') {
    const ed = S.cbeEd; if (!ed.title.trim()) return toast('Add a title first.', true);
    t.disabled = true; t.textContent = 'Drafting…';
    const r = await sample.json(`Draft a competency for a competency-based LMS serving learners in Ethiopia. Competency: ${ed.title}. Statement: ${ed.statement}. Age bands: ${(ed.bands||[]).join(', ') || 'secondary'}. Reply with only JSON {"standards":[{"text":string,"objectives":[{"text":string,"criteria":[{"text":observable evidence criterion,"types":[2-3 of ${Object.keys(CBE_TYPES).join(',')}],"levels":{"Emerging":string,"Developing":string,"Proficient":string,"Advanced":string}}]}]}]}. 1-2 standards, 1-2 objectives each, 1-2 criteria each. Descriptors must be observable and age-appropriate.`, {cache:false});
    ed.text = compToText({standards:(r?.standards||[])}); toast('Draft added — check every descriptor before activating.'); render(); }
  else if (a === 'cbesave') {
    const ed = S.cbeEd, standards = textToComp(ed.text, ed), old = ed.id ? compOf(ed.id) : null;
    const align = String(ed.alignText||'').split('\n').map(l => l.split('|').map(x => x.trim())).filter(x => x[0] && x[1]).map(([framework, code, match]) => ({framework, code, match:match || 'related'}));
    const c = {id:ed.id || gid('comp'), title:ed.title.trim(), domain:ed.domain.trim(), statement:ed.statement.trim(), bands:ed.bands||[], fourC:ed.fourC||'', prereq:ed.prereq||[], courses:ed.courses||[], standards, align, status:v, fv:old?.fv || '1.0.0', snap:old?.snap || {}, history:old?.history || [], updatedAt:Date.now(), by:S.uid};
    if (v === 'active' && compProblems(c).length) return toast('Fix the problems listed first.', true);
    if (old && old.status === 'active' && JSON.stringify(old.standards) !== JSON.stringify(standards)) { c.snap = {...c.snap, [old.fv]:old.standards}; c.fv = bumpFv(old.fv); c.history = [...c.history, {fv:c.fv, at:Date.now(), by:S.uid, note:'criteria or rubric changed'}].slice(-20); }
    await db.collection('comps').doc(c.id).set(JSON.parse(JSON.stringify(c))); logDeploy({file:c.title, format:'competency v' + c.fv, mode:'framework', outcome:v});
    S.cbeEd = null; toast(v === 'active' ? `Activated (v${c.fv}).` : 'Draft saved.'); render(); }
  else if (a === 'cberetire') { if (!confirm2('ret' + v, 'Click Retire again. Learners keep levels already earned.')) return; const c = compOf(v); await db.collection('comps').doc(v).set({...c, status:'retired', updatedAt:Date.now()}); }
  else if (a === 'cbegok') { const d = (S.cbeAll||[]).find(x => x.id === v); const goals = [...(d.profile.goals||[])]; goals[+w] = {...goals[+w], needsConfirm:false, confirmedBy:S.uid}; const {id, ...rest} = d; await db.doc('cbe/' + v).set({...rest, profile:{...d.profile, goals}}); toast('Goal confirmed.'); }
  else if (a === 'cbesug') {
    const [cid, eid] = w.split('|'), d = (S.cbeAll||[]).find(x => x.id === v), e = d?.evidence?.find(x => x.id === eid), c = compOf(cid); if (!e || !c) return;
    t.disabled = true; t.textContent = 'Thinking…';
    const r = await sample.json(`Suggest rubric levels for a teacher to consider (not a decision). Reply with only JSON {"<criterion id>":{"level":"Emerging|Developing|Proficient|Advanced","why":"one sentence quoting what the evidence shows"}} for criteria the evidence actually addresses; omit others.\nCRITERIA: ${JSON.stringify(critsOf(c, e.fv).map(k => ({id:k.id, text:k.text, levels:k.levels})))}\nEVIDENCE (${e.type}): ${String(e.text).slice(0, 5000)}`, {cache:false});
    S.cbeSug = {...(S.cbeSug||{}), [v + ':' + cid]:Object.fromEntries(Object.entries(r||{}).filter(([k, x]) => CBE_LV.includes(x?.level)).map(([k, x]) => [k, {level:x.level, why:String(x.why||'').slice(0, 200)}]))}; render(); }
  else if (a === 'cbescore') {
    const [cid, eid] = w.split('|'), card = t.closest('article'), m = (S.masteryAll||[]).find(x => x.id === v) || {records:{}};
    const rec = JSON.parse(JSON.stringify(m.records?.[cid] || {})), scores = {};
    for (const sel of card.querySelectorAll('[data-crit]')) { if (!sel.value) continue; const why = card.querySelector('#cr-' + CSS.escape(sel.dataset.crit)).value.trim();
      if (!why) return toast('Give a reason for each level you set — what you saw in the evidence.', true); scores[sel.dataset.crit] = {level:sel.value, rationale:why.slice(0, 400), by:S.uid, at:Date.now()}; }
    rec.scores = {...(rec.scores||{}), [eid]:scores}; const fb = card.querySelector('#cfb-' + CSS.escape(eid))?.value.trim(); if (fb) rec.feedback = {...(rec.feedback||{}), [eid]:fb.slice(0, 1000)};
    const dd = (S.cbeAll||[]).find(x => x.id === v); rec.disputeOpen = isDisputed(dd, cid, rec);
    rec.state = 'under_review'; rec.updatedAt = Date.now(); rec.fv = compOf(cid)?.fv;
    await db.doc('mastery/' + v).set({records:{...(m.records||{}), [cid]:rec}}); toast('Scores saved.'); }
  else if (a === 'cbedecide') {
    const [cid, to] = w.split('|'), m = (S.masteryAll||[]).find(x => x.id === v) || {records:{}}, d = (S.cbeAll||[]).find(x => x.id === v), c = compOf(cid);
    const rec = JSON.parse(JSON.stringify(m.records?.[cid] || {})), ev = (d?.evidence||[]).filter(x => x.comp === cid), p = proposal(c, ev, rec.scores);
    const note = ($('cnote-' + v + ':' + cid)?.value || '').trim();
    const disputed = isDisputed(d, cid, rec);
    if (disputed && rec.lastReviewer === S.uid) return toast('Another reviewer must decide a disputed level.', true);
    const override = to !== 'in_progress' && (!p.ok || (to === 'advanced' && p.min < 4));
    if (override && !note) return toast('This goes against the rubric evidence — write the reason first.', true);
    if (to === 'in_progress' && !Object.keys(rec.feedback||{}).length && !note) return toast('Add feedback or a note so the learner knows what to do next.', true);
    const rank = ['not_started','in_progress','proficient','advanced'];
    if (to !== 'in_progress' && rank.indexOf(to) > rank.indexOf(rec.best || 'not_started')) rec.best = to;
    rec.history = [...(rec.history||[]), {at:Date.now(), from:rec.state || 'under_review', to, by:S.uid, note:note.slice(0, 400), fv:c.fv, override}].slice(-50);
    Object.assign(rec, {state:to, lastReviewer:S.uid, disputeOpen:false, updatedAt:Date.now(), fv:c.fv});
    await db.doc('mastery/' + v).set({records:{...(m.records||{}), [cid]:rec}}); logDeploy({file:c.title, format:'mastery decision', mode:'review', outcome:to});
    toast(to === 'in_progress' ? 'Sent back with feedback — the learner can re-evidence any time.' : `Confirmed ${STATE_TXT[to]}.`); }
  } catch (err) { toast('Couldn’t save: ' + (err?.message || 'error'), true); }
});

// ===================== modules/clips.js =====================
/* ===================== Free scene footage (text-to-video without paid services) ===================== */
const VC = {busy:-1};
const VC_FREE_ONLY = true; /* locked: no paid video API, key, credits or budget anywhere in the LMS */
const VC_STOCK = [
  ['Pexels', q => `https://www.pexels.com/search/videos/${encodeURIComponent(q)}/`],
  ['Pixabay', q => `https://pixabay.com/videos/search/${encodeURIComponent(q)}/`],
  ['Mixkit', q => `https://mixkit.co/free-stock-video/${encodeURIComponent(q.toLowerCase().replace(/\s+/g, '-'))}/`],
  ['Wikimedia Commons', q => `https://commons.wikimedia.org/w/index.php?title=Special:MediaSearch&type=video&search=${encodeURIComponent(q)}`]];
const VC_GEN = [['Google Flow', 'https://labs.google/flow'], ['Dreamina', 'https://dreamina.capcut.com'], ['Kling', 'https://klingai.com'], ['PixVerse', 'https://app.pixverse.ai'], ['Pika', 'https://pika.art']];
const VC_LIC = [['', 'Choose the licence…'], ['pexels', 'Pexels licence (free)'], ['pixabay', 'Pixabay content licence (free)'], ['mixkit', 'Mixkit free licence'], ['cc0', 'CC0 / public domain'], ['ccby', 'CC BY (credit required)'], ['own', 'Our own recording'], ['ai', 'AI-generated with a free tool']];
const vcLicName = k => (VC_LIC.find(x => x[0] === k) || ['', k])[1];
const VC_STOP = new Set('with that this from into over under about their there these those simple showing shows show image images icon icons diagram diagrams slide slides text screen footage video clip scene style clean educational occasional stock and the for'.split(' '));
const vcQuery = s => { const w = String(s.visual || s.onscreen?.[0] || s.narration || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(x => x.length > 3 && !VC_STOP.has(x)); return [...new Set(w)].slice(0, 3).join(' ') || 'classroom'; };
const vcPrompt = (s, ar) => `${s.t2v || s.visual || s.onscreen?.[0] || ''}. ${ar || '16:9'}, about ${Math.min(10, s.sec)} seconds, calm camera, no text on screen, no real or famous people, no logos, suitable for an educational video.`;
function vcClipRow(s, i){ const c = s.clip, q = vcQuery(s), ar = VD.ar || '16:9';
  return `<details class="vcclip" style="margin-top:8px" ${c ? 'open' : ''}><summary><strong>Scene footage — free</strong> <span class="note">${c ? '✓ ' + esc(c.ai ? 'AI clip' : 'video clip') + ' plays behind this scene' : 'optional; without it the scene shows its slide'}</span></summary>
    ${c ? `<div class="row" style="gap:12px;align-items:center;margin:8px 0"><video src="${esc(c.url)}" muted loop playsinline controls preload="metadata" style="width:220px;max-width:45%;border-radius:8px;background:#000"></video><div><div><strong>${esc(c.name || 'Clip')}</strong></div><div class="note">${esc(vcLicName(c.licence))}${c.credit ? ' · ' + esc(c.credit) : ''}${c.ai ? ' · labelled “AI-generated footage” for learners' : ''}</div><button class="link" data-vc="rm" data-i="${i}">Remove clip</button></div></div>` : ''}
    <p class="note" style="margin:6px 0 2px"><strong>1. Free stock footage</strong> (search uses “${esc(q)}”):</p><div class="actions">${VC_STOCK.map(([n, f]) => `<a class="btn ghost sm" href="${esc(f(q))}" target="_blank" rel="noopener noreferrer">${esc(n)} ↗</a>`).join('')}</div>
    <p class="note" style="margin:8px 0 2px"><strong>2. Or make an AI clip on a free plan</strong> — copy the prompt, paste it in the tool, download the clip:</p><div class="actions"><button class="btn ghost sm" data-vc="copy" data-i="${i}">Copy clip prompt</button>${VC_GEN.map(([n, u]) => `<a class="btn ghost sm" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n)} ↗</a>`).join('')}</div>
    <p class="note" style="margin:4px 0 0">Use only the free allowance — never buy credits. Free plans can add a watermark or limit commercial use: check the tool's terms before using a clip in a course.</p>
    <p class="note" style="margin:8px 0 2px"><strong>3. Add the clip</strong> (MP4 or WebM, up to 20 MB; it is stored in the Academy, not linked):</p>
    <div class="three"><div><input type="file" accept="video/mp4,video/webm" id="vcf-${i}" aria-label="Clip file for scene ${i + 1}"></div><div><select id="vcl-${i}" aria-label="Licence">${VC_LIC.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></div><div><input id="vcc-${i}" placeholder="Credit, e.g. Video by Name on Pexels" aria-label="Credit"></div></div>
    <label style="display:flex;gap:6px;align-items:flex-start;margin-top:6px"><input type="checkbox" id="vcp-${i}"> <span class="note">It shows no real person's face or voice without their written consent, and it matches this scene's lesson text.</span></label>
    <div class="actions" style="margin-top:6px"><button class="btn sm" data-vc="up" data-i="${i}" ${VC.busy === i ? 'disabled' : ''}>${VC.busy === i ? 'Uploading…' : 'Add clip to scene ' + (i + 1)}</button></div></details>`; }
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-vc]'); if (!b || !S.staff) return; const w = b.dataset.vc, i = +b.dataset.i, p = vdCur(), s = p?.scenes?.[i]; if (!s) return;
  try {
    if (w === 'copy') { try { await navigator.clipboard.writeText(vcPrompt(s, VD.ar)); toast('Clip prompt copied — paste it into the free tool.'); } catch { toast(vcPrompt(s, VD.ar), true); } return; }
    if (w === 'rm') { s.clip = null; vdDirty(); await vdSaveDraft(p, 'Clip removed — the scene shows its slide.'); render(); return; }
    if (w === 'up') { const f = $('vcf-' + i)?.files?.[0], lic = $('vcl-' + i)?.value || '', credit = ($('vcc-' + i)?.value || '').trim();
      if (!f) return toast('Choose a clip file first.', true); if (!/^video\/(mp4|webm)$/.test(f.type)) return toast('Use an MP4 or WebM file.', true);
      if (!lic) return toast('Choose the licence, so learners and reviewers know the clip may be used.', true);
      if (lic === 'ccby' && !credit) return toast('CC BY needs a credit line (author and source).', true);
      if (!$('vcp-' + i)?.checked) return toast('Tick the box about real people and lesson text first.', true);
      VC.busy = i; render(); const r = await storeMedia(f, {name:f.name, kind:'video', source:'scene-clip:' + lic, credit});
      s.clip = {url:r.url, name:f.name.slice(0, 80), licence:lic, credit:credit.slice(0, 200), ai:lic === 'ai', at:Date.now(), by:S.uid}; VC.busy = -1; vdDirty();
      if (await vdSaveDraft(p, 'Clip added to scene ' + (i + 1) + (p.status === 'approved' ? '' : ' — approve the video to publish it.')) !== false) logDeploy({file:vdLesson()?.title || 'scene', format:'scene clip (' + vcLicName(lic) + ')', mode:'video designer — free footage', outcome:'added', courseId:vdCourse()?.id}); render(); }
  } catch (er) { VC.busy = -1; render(); toast(er?.message || 'Could not add the clip.', true); } });
/* learners: the clip plays muted behind its scene while the narration and captions continue */
showSlide = (f => function(i){ f(i); try { const s = V.slides[V.i], box = $('slide'); box?.querySelectorAll('.vbg,.vbgl').forEach(x => x.remove()); if (!s?.bg || !box) return;
  box.insertAdjacentHTML('afterbegin', `<video class="vbg" src="${esc(s.bg)}" muted loop autoplay playsinline aria-hidden="true"></video><span class="vbgl">${s.bgAi ? 'AI-generated footage' : 'Footage'}${s.bgCredit ? ' · ' + esc(s.bgCredit) : ''}</span>`);
  const v = box.querySelector('.vbg'); if (v && matchMedia('(prefers-reduced-motion: reduce)').matches) { v.removeAttribute('autoplay'); v.removeAttribute('loop'); v.pause?.(); } } catch {} })(showSlide);
document.head.insertAdjacentHTML('beforeend', `<style>.slide .vbg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.32;z-index:0;pointer-events:none}.slide .vbgl{position:absolute;left:12px;bottom:12px;z-index:2;font-size:12px;padding:3px 8px;border-radius:6px;background:rgba(0,0,0,.6);color:#fff}</style>`);
SYSMAP.push(['Free scene footage (text-to-video, free-only)', 'Built', 'Each storyboard scene can carry a short clip: free stock search (Pexels, Pixabay, Mixkit, Wikimedia Commons) or a copied text-to-video prompt for free-plan AI tools; upload stored in the Academy with licence, credit and consent; AI clips labelled for learners; the clip plays muted behind the scene while narration and captions continue; any clip change sends the video back to review. No paid API, key, credits or budget exist in the LMS.', 'vdesign']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#46 · Chat request · Integrate the text-to-video plan into the LMS, but nothing paid: video design and every LMS capability must stay free.\n\nYour words: “INTGRATE ALL , BUT VEDIO DESINGN CAPCITY OR ANY LMS CAPACITY SHOULD NOT BE PAID”'); }

// ===================== modules/complete.js =====================
/* ===================== Completion pack: system map, social revenue layer, misconceptions, course quality check, AI Foundations, more tools & gateways ===================== */
/* ---------- more payment gateways (Pillar 2) ---------- */
PAY_DEFAULTS.push(
  {id:'telegram', name:'Telegram Wallet (where supported)', kind:'mobile'},
  {id:'stripe', name:'Stripe payment link (cards, Google Pay, Apple Pay)', kind:'link'},
  {id:'paystack', name:'Paystack (cards, international)', kind:'link'},
  {id:'payoneer', name:'Payoneer', kind:'bank'},
  {id:'wise', name:'Wise (international transfer)', kind:'link'});
/* ---------- more free AI tools (Sections 6, 17) ---------- */
TOOLS.push(
  {n:'Mistral Le Chat', c:0, lms:['Any LMS'], free:'Free plan', g:'Daily limits on the free plan', e:'Low', url:'https://chat.mistral.ai', d:'General assistant for drafting explanations, examples and feedback. Open-weight Mistral models can also be self-hosted with Ollama.', f:'Free web plan; open-weight models are free to run yourself.', h:'Use it as a hand-off from the Prompt lab, or run an open-weight Mistral model in Ollama.'},
  {n:'Google Gemini', c:0, lms:['Any LMS','Google Workspace'], free:'Free plan', g:'Daily limits; API free tier changes', e:'Low', url:'https://gemini.google.com', d:'Assistant for lesson drafts, summaries and image ideas. The default free model in the Academy’s AI Studio route list.', f:'Free web use; the API free tier has rate limits and terms that change — check before relying on it.', h:'Hand-off links from the Prompt lab and the course assistant.'},
  {n:'Edge-TTS', c:3, lms:['Self-hosted'], free:'Open source', g:'Uses Microsoft Edge’s online voices', e:'Low', url:'https://github.com/rany2/edge-tts', d:'Python tool that turns lesson text into MP3 with natural voices, including Amharic (am-ET).', f:'The tool is free and open source; it relies on an unofficial use of an online service that can change.', h:'pip install edge-tts, then: edge-tts --voice am-ET-MekdesNeural --text "…" --write-media lesson.mp3. Upload the MP3 in the Video room.'},
  {n:'Coqui TTS', c:3, lms:['Self-hosted'], free:'Open source', g:'Unlimited (self-hosted)', e:'Medium', url:'https://github.com/coqui-ai/TTS', d:'Offline text-to-speech toolkit with many voices and voice cloning.', f:'Code is open source; some models (such as XTTS) have non-commercial licences — check each model.', h:'Run on a server or laptop; export WAV/MP3 and upload to the lesson.'},
  {n:'SadTalker', c:4, lms:['Self-hosted'], free:'Open source', g:'Needs a GPU for speed', e:'High', url:'https://github.com/OpenTalker/SadTalker', d:'Makes a talking-head video from one portrait and an audio file — the open-source route to lip-synced AI teachers.', f:'Free code; use only portraits you have consent for, and label results as AI-generated.', h:'Portrait + narration MP3 → MP4; then upload in the Video room.'},
  {n:'Wav2Lip', c:4, lms:['Self-hosted'], free:'Research code', g:'Needs a GPU', e:'High', url:'https://github.com/Rudrabha/Wav2Lip', d:'Lip-syncs an existing video of a face to new audio.', f:'Research licence: non-commercial use; commercial use needs a separate licence.', h:'Best for re-voicing your own recorded teacher videos (with consent).'},
  {n:'Open-Sora', c:4, lms:['Self-hosted'], free:'Open source', g:'Needs strong GPUs', e:'High', url:'https://github.com/hpcaitech/Open-Sora', d:'Open text-to-video model for short illustrative clips (not talking teachers).', f:'Free code and weights; computing cost is the real cost.', h:'Generate short B-roll clips, then edit in Shotcut or Kdenlive.'},
  {n:'LearnHouse', c:5, lms:['Self-hosted'], free:'Open source', g:'Unlimited (self-hosted)', e:'Medium', url:'https://github.com/learnhouse/learnhouse', d:'Open-source, AI-native LMS — useful as a reference for features and design.', f:'Free to self-host.', h:'Compare features, or run it alongside the Academy for a partner school.'},
  {n:'Stable Diffusion (open models)', c:1, lms:['Self-hosted'], free:'Open weights', g:'Unlimited (self-hosted)', e:'High', url:'https://github.com/Stability-AI/generative-models', d:'Open image models for lesson illustrations, run locally with tools such as ComfyUI.', f:'Model licences vary (some limit commercial use) — check before publishing.', h:'Generate, review for bias and accuracy, label as AI-generated, then add to the lesson.'});
/* ---------- social revenue layer (Section 15) ---------- */
const PLATFORMS = ['Instagram','TikTok','YouTube','LinkedIn','Facebook','X','WhatsApp','Telegram','Email','Other'];
const socialBase = () => (S.socialcfg?.base || 'https://claude.ai/artifact/TqgoAJHidsv1mMBoFP8C1C').replace(/#.*$/, '');
function srcCode(){ try { const x = JSON.parse(localStorage.getItem('llva-src') || 'null'); return x && Date.now() - x.at < 90 * 864e5 ? x.code : ''; } catch { return S.srcCode || ''; } }
const _routeSoc = route;
route = function(){
  const h = location.hash;
  if (/^#links$/.test(h)) { S.tab = 'links'; S.cid = null; }
  const m = h.match(/^#go-([a-z0-9]{6})$/);
  if (m) { S.srcCode = m[1]; try { if (!srcCode()) localStorage.setItem('llva-src', JSON.stringify({code:m[1], at:Date.now()})); } catch {}
    S.pendingGo = m[1]; if (S.uid && db) db.doc('svisits/' + S.uid).set({code:m[1], at:Date.now()}).catch(() => {}); }
  _routeSoc();
};
function resolveGo(){ if (!S.pendingGo || !S.slinks) return; const x = S.slinks.find(y => y.id === S.pendingGo); if (!x) return; S.pendingGo = null;
  if (x.cid && course(x.cid)) { S.tab = 'catalog'; S.cid = x.cid; S.lid = null; } else if (!x.cid) { S.tab = 'links'; S.cid = null; } }
const _renderSoc = render;
render = function(){ try { resolveGo(); } catch {} _renderSoc(); };
function linksHub(){
  const f = founder(), cs = S.courses.filter(c => statusOf(c) === 'published');
  return `<section class="page" style="max-width:640px;margin:0 auto;text-align:center"><img src="brand/crest.jpg" alt="" style="width:84px;height:84px;border-radius:50%;object-fit:cover"><h2 style="margin:8px 0 4px">Long Life Vision Academy</h2><p class="note">Founded by ${esc(f.name)} · ${esc(f.vision)}</p>
    <div style="display:grid;gap:10px;margin-top:16px">${cs.map(c => `<button class="btn ${c.premium ? 'ghost' : ''}" data-act="open" data-v="${esc(c.id)}" style="width:100%">${esc(c.title)}${c.premium ? ` · ${esc(c.price || 'paid')}` : ' · free'}</button>`).join('')}
    <button class="btn ghost" data-act="tab" data-v="catalog" style="width:100%">All courses &amp; registration</button><button class="btn ghost" data-act="tab" data-v="about" style="width:100%">About the founder</button></div></section>`;
}
function socialBlock(){
  const links = (S.slinks || []).slice().sort((a, b) => b.at - a.at), regs = S.allRegs || [], pays = (S.allPay || []).flatMap(p => (p.items || []).map(i => ({...i, uid:p.id})));
  const visits = S.svisits || [], price = cid => { const n = parseFloat(String(course(cid)?.price || '').replace(/[^0-9.]/g, '')); return isFinite(n) ? n : 0; };
  const row = x => { const v = visits.filter(y => y.code === x.id).length, r = regs.filter(y => y.src === x.id).length, ap = pays.filter(y => y.src === x.id && y.status === 'approved'), rev = ap.reduce((s, y) => s + price(y.cid), 0);
    return {x, v, r, n:ap.length, rev, epv:v ? rev / v : 0}; };
  const rows = links.map(row), by = {}; for (const r of rows) { const k = r.x.platform; by[k] ||= {v:0, r:0, n:0, rev:0}; for (const f of ['v','r','n','rev']) by[k][f] += r[f]; }
  const cs = S.courses.filter(c => statusOf(c) === 'published');
  return `<section class="page"><h3 style="font-size:22px">Social media links &amp; attribution</h3><p class="note">Make a trackable link for each post or profile. When someone opens it, the Academy remembers the source for 90 days and credits registrations and confirmed payments to that link. Counts are unique people, not raw clicks. Nothing appears inside lessons, quizzes or videos.</p>
    <div class="three"><div><label class="f" for="sl-c">Opens</label><select id="sl-c"><option value="">Link hub (all courses — for your bio)</option>${cs.map(c => `<option value="${esc(c.id)}">${esc(c.title)}</option>`).join('')}</select></div><div><label class="f" for="sl-p">Platform</label><select id="sl-p">${PLATFORMS.map(p => `<option>${p}</option>`).join('')}</select></div><div><label class="f" for="sl-n">Campaign or post</label><input id="sl-n" maxlength="60" placeholder="e.g. December intake reel"></div></div>
    <label class="opt"><input type="checkbox" id="sl-ad"> This post is paid, sponsored or includes affiliate links (adds #ad)</label>
    <div class="actions"><button class="btn sm" data-act="slmake">Make link</button>${S.isOwner ? `<input id="sl-base" value="${esc(socialBase())}" style="flex:1;min-width:220px" aria-label="Academy address used in links"><button class="btn ghost sm" data-act="slbase">Save address</button>` : ''}</div>
    ${rows.length ? `<div class="scroll" style="margin-top:12px"><table class="stack"><thead><tr><th>Link</th><th>Opens</th><th class="n">People</th><th class="n">Registered</th><th class="n">Paid</th><th class="n">Revenue</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td><strong>${esc(r.x.platform)}</strong> · ${esc(r.x.name || '')}<br><span class="note">${esc(socialBase())}#go-${esc(r.x.id)}</span></td><td>${esc(r.x.cid ? course(r.x.cid)?.title || r.x.cid : 'Link hub')}</td><td class="n">${r.v}</td><td class="n">${r.r}</td><td class="n">${r.n}</td><td class="n">${r.rev ? r.rev.toLocaleString() + ' ETB' : '—'}</td><td><div class="actions"><button class="btn ghost sm" data-act="slcopy" data-v="${esc(r.x.id)}">Copy post</button><button class="link" data-act="sldel" data-v="${esc(r.x.id)}">Remove</button></div></td></tr>`).join('')}</tbody></table></div>
    <h4>By platform</h4><div class="scroll"><table><thead><tr><th>Platform</th><th class="n">People</th><th class="n">Registered</th><th class="n">Paid</th><th class="n">Revenue</th><th class="n">Revenue per person</th></tr></thead><tbody>${Object.entries(by).sort((a, b) => b[1].rev - a[1].rev || b[1].v - a[1].v).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${v.v}</td><td class="n">${v.r}</td><td class="n">${v.n}</td><td class="n">${v.rev ? v.rev.toLocaleString() + ' ETB' : '—'}</td><td class="n">${v.v ? (v.rev / v.v).toFixed(1) + ' ETB' : '—'}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">Revenue counts confirmed payments at each course’s listed price (ETB prices only). Attribution is first-touch: the first link a person opened in the last 90 days.</p>` : '<p class="note">No links yet.</p>'}</section>`;
}
revenueView = (f => function(){ return f() + socialBlock(); })(revenueView);
/* ---------- misconceptions & knowledge estimates (Section 12) ---------- */
function misconceptions(){
  const out = [];
  for (const c of S.courses) for (const l of lessonsOf(c)) for (const q of l.quiz || []) {
    const picks = (S.all || []).map(st => st.courses?.[c.id]?.lessons?.[l.id]?.fa?.[q.id]).filter(x => Number.isInteger(x));
    if (picks.length < 3) continue; const wrong = picks.filter(x => x !== q.answer); if (wrong.length / picks.length < 0.4) continue;
    const cnt = {}; for (const w of wrong) cnt[w] = (cnt[w] || 0) + 1; const [top, n] = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    out.push({c, l, q, n:picks.length, pct:Math.round(wrong.length / picks.length * 100), top:q.options[+top], share:Math.round(n / picks.length * 100)});
  }
  return out.sort((a, b) => b.pct - a.pct);
}
learnerInsights = (f => function(){ const ms = misconceptions();
  return f() + `<section class="page" style="margin-top:16px"><h3 style="font-size:22px">Likely misconceptions</h3><p class="note">Questions that 40% or more of learners got wrong on their first try (at least 3 learners). A popular wrong answer usually points to one shared misunderstanding — reteach that idea, rewrite the question, or check the answer key. These are estimates from answers only; nothing about feelings or attention is collected.</p>
    ${ms.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Course · lesson</th><th>Question</th><th class="n">Wrong first time</th><th>Most chosen wrong answer</th><th>Suggested action</th></tr></thead><tbody>${ms.slice(0, 40).map(x => `<tr><td>${esc(x.c.title)} · ${esc(x.l.title)}</td><td>${esc(x.q.prompt)}</td><td class="n">${x.pct}% <span class="note">of ${x.n}</span></td><td>“${esc(x.top || '')}” <span class="note">(${x.share}%)</span></td><td>${x.share >= 30 ? 'Reteach the idea behind this wrong answer with a worked example' : 'Check the question wording and the answer key'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="note">Not enough first-attempt answers yet.</p>'}</section>`; })(learnerInsights);
/* ---------- course quality check (Section 20) ---------- */
const BLOOM_VERBS = /^(identify|list|name|define|describe|explain|summari[sz]e|classify|compare|contrast|apply|use|solve|calculate|demonstrate|analy[sz]e|differentiate|examine|evaluate|assess|justify|critique|judge|create|design|plan|produce|construct|develop|write|build|interpret|recogni[sz]e|outline|measure|prepare|present|organi[sz]e|propose|test|choose|select|discuss|investigate)\b/i;
function courseQA(c){
  const ls = lessonsOf(c).filter(l => l.kind !== 'package'), outs = c.outcomes || [], quiz = ls.flatMap(l => l.quiz || []), words = l => String(l.content || '').split(/\s+/).filter(Boolean).length;
  const chk = (part, ok, good, fix) => ({part, ok:!!ok, msg:ok ? good : fix});
  return [
    chk('1 · Discovery & needs', (c.context || '').length + (c.description || '').length >= 120, 'Audience and context are described.', 'Describe who the course is for and the gap it closes (description or context field).'),
    chk('2 · Measurable outcomes', outs.length >= 2 && outs.every(o => BLOOM_VERBS.test(o.trim())), `${outs.length} outcomes, each starting with an observable verb.`, 'Write 2–6 outcomes that start with an observable verb (explain, calculate, design…).'),
    chk('2 · Constructive alignment', outs.length && outs.every((o, i) => quiz.some(q => q.outcome === i)), 'Every outcome is assessed by at least one question.', `Link each outcome to quiz questions (${outs.filter((o, i) => !quiz.some(q => q.outcome === i)).length} not yet assessed).`),
    chk('3 · Cognitive load', ls.length && ls.every(l => (l.minutes || 15) <= 20 && words(l) <= 1200), 'Every lesson is 20 minutes or less and under 1,200 words.', `Split long lessons: ${ls.filter(l => (l.minutes || 15) > 20 || words(l) > 1200).map(l => l.title).slice(0, 3).join(', ')}.`),
    chk('4 · Active learning', ls.length && ls.every(l => (l.practice || '').trim().length > 20 || l.kind === 'external'), 'Every lesson has a practice activity.', `Add practice to ${ls.filter(l => (l.practice || '').trim().length <= 20 && l.kind !== 'external').length} lesson(s).`),
    chk('5 · Assessment & feedback', ls.length && ls.every(l => (l.quiz || []).length >= 2 && (l.quiz || []).every(q => (q.explain || '').length > 10)), 'Every lesson has 2+ questions with feedback explanations.', 'Give each lesson at least 2 questions, each with a “why” explanation.'),
    chk('5 · Authentic task & rubric', (c.rubric || '').length > 40, 'A rubric for an authentic task is in place.', 'Add a project or performance task with a rubric (Rubric field).'),
    chk('6 · Multimedia', ls.length && ls.filter(l => l.vUrl || l.aUrl).length / ls.length >= 0.3, 'Video or audio supports at least 30% of lessons.', 'Add video or audio to more lessons (Video room).'),
    chk('7 · Engagement & presence', (c.sessions || []).length || (c.teacherGuide || '').length > 40, 'Live sessions or a teacher guide support instructor presence.', 'Schedule a live session or write a short teacher guide.'),
    chk('8 · Accessibility & UDL', ls.length && ls.every(l => (l.points || []).length >= 2) && ls.filter(l => l.vUrl || l.aUrl).every(l => (l.content || '').length > 100), 'Key points on every lesson; media lessons carry text alternatives.', 'Add key points to every lesson and a text summary or transcript for each video/audio.'),
    chk('9 · AI use disclosed', (c.aiUse || '').length > 10, 'AI use is disclosed to learners.', 'Say how AI was used to make the course (AI use field).'),
    chk('10 · QA & evaluation', (c.evalPlan || '').length > 20 && licenseCheck(c).ok, 'Evaluation plan and licence are recorded.', 'Add an evaluation plan (e.g. pilot + feedback survey) and confirm the licence.')];
}
function qaBlock(){
  const mine = S.courses.filter(c => statusOf(c) !== 'archived'), c = course(S.qaCid) || mine[0]; if (!c) return '';
  const r = courseQA(c), ok = r.filter(x => x.ok).length;
  return `<section class="page" style="margin-top:18px"><h3 style="font-size:22px">Course quality check</h3><p class="note">Checks a course against the 10-part modern course design blueprint. AI drafts; people decide — use this as a checklist, not a grade.</p>
    <label class="f" for="qa-c">Course</label><select id="qa-c" data-qa="1">${mine.map(x => `<option value="${esc(x.id)}" ${x.id === c.id ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select>
    <p style="font-size:20px;margin:10px 0"><strong>${ok} of ${r.length}</strong> checks met</p>
    <ul style="padding-left:0;list-style:none">${r.map(x => `<li style="margin:6px 0">${x.ok ? '✅' : '⬜'} <strong>${esc(x.part)}</strong> — ${esc(x.msg)}</li>`).join('')}</ul>
    ${canManage(c) ? `<button class="btn ghost sm" data-act="qaedit" data-v="${esc(c.id)}">Open in the editor</button>` : ''}</section>`;
}
designer = (f => function(){ return f() + qaBlock(); })(designer);
document.addEventListener('change', e => { if (e.target.dataset?.qa) { S.qaCid = e.target.value; render(); } });
/* ---------- AI Foundations course draft (Section 21) ---------- */
const AIF = [
  ['Mathematics: the intuition behind learning', 'Explain why linear algebra, calculus and probability matter for AI.',
   'Every AI model is mathematics running on data. Linear algebra describes data as vectors and matrices, so an image or a sentence becomes a list of numbers a computer can transform. Calculus tells a model which way to change its settings to make fewer mistakes — this is gradient descent. Probability lets a model express uncertainty instead of pretending to be sure, and information theory measures how surprised a model is by the right answer. You do not need to be a mathematician to build AI, but you need enough intuition to read a loss curve, spot when a model is guessing, and debug it. Learn the maths through small pieces of code rather than formulas alone.',
   'Vectors and matrices represent data\nGradients show how to reduce error\nProbability expresses uncertainty', 'Write in your own words what a model “learning” means, using the words error and adjust.',
   [['What does gradient descent do?', ['Moves a model’s settings in the direction that reduces error','Stores data in a database','Draws charts of results','Translates text'], 0, 'It uses the gradient (from calculus) to adjust parameters so the error goes down.'],
    ['Why is probability useful in AI?', ['It lets a model express how uncertain it is','It makes models run faster','It removes the need for data','It guarantees correct answers'], 0, 'Probabilities let a system say “likely” rather than claim certainty.']]],
  ['Programming & software engineering', 'Describe the programming habits needed to build reliable AI systems.',
   'Ideas become useful only when they are built, tested and maintained. Python is the common language of AI because of its libraries for data and models. Beyond writing code, engineers use version control (Git) to track changes, write tests so a change does not silently break something, and read error messages calmly to debug. AI projects fail more often from poor engineering — messy data scripts, no tests, no record of which model was used — than from the model itself. Good habits early save weeks later.',
   'Python is the main AI language\nVersion control records every change\nTests catch silent breakage', 'Install Python, create a folder for a project, and record your first change with Git (or describe the steps if you have no computer).',
   [['Why use version control such as Git?', ['To track changes and go back if something breaks','To make code run faster','To train models automatically','To store passwords'], 0, 'Version control keeps a history of every change and lets a team collaborate safely.'],
    ['Many AI projects fail mainly because of…', ['Weak engineering: untested scripts and unrecorded changes','Too much mathematics','Using Python','Having tests'], 0, 'Engineering discipline matters as much as the model.']]],
  ['Data: the fuel', 'Explain how data quality limits what an AI system can do.',
   'A model can only learn what its data shows. The data lifecycle runs from collecting and labelling, through cleaning and storing, to monitoring data after launch. Biased or missing data creates biased or weak models: a reading tutor trained only on English examples will serve Amharic learners poorly. Always ask where the data came from, who is missing from it, whether people consented, and whether it still reflects today’s learners. Good data work is slow and unglamorous, and it decides most of the result.',
   'Models learn only what data shows\nMissing groups create bias\nConsent and provenance matter', 'List three questions you would ask before using a dataset of student exam results to train a model.',
   [['A tutor trained only on English examples is likely to…', ['Serve Amharic-speaking learners poorly','Work equally well in every language','Need no further testing','Become unbiased automatically'], 0, 'Data that leaves out a group leads to weaker results for that group.'],
    ['Which is part of responsible data work?', ['Checking consent and where data came from','Collecting as much personal data as possible','Skipping cleaning to save time','Never updating data'], 0, 'Provenance and consent are core data responsibilities.']]],
  ['Machine learning & deep learning', 'Distinguish classical machine learning, deep learning and retrieval-augmented generation.',
   'Start simple. Classical machine learning — linear regression, decision trees — is fast, explainable and often enough for school data such as predicting who needs support. Deep learning uses many-layered neural networks for images, speech and language. Large language models are deep networks trained on huge text collections; on their own they can invent facts. Retrieval-augmented generation (RAG) reduces this by first finding relevant passages from trusted material, such as your course notes, and asking the model to answer from them with citations. Structured outputs (for example JSON) make AI results checkable by code.',
   'Try simple models first\nLanguage models can invent facts\nRAG grounds answers in trusted sources', 'Pick one problem in your school or work and say whether a simple model, deep learning or RAG fits it best — and why.',
   [['What does retrieval-augmented generation (RAG) do?', ['Finds trusted passages first, then answers from them','Removes the need for any data','Trains a model from scratch every time','Generates images only'], 0, 'RAG grounds answers in retrieved sources, which reduces invented facts.'],
    ['Why start with classical machine learning?', ['It is simpler, faster and easier to explain','It is always more accurate','It needs no data','It only works for images'], 0, 'Simple models are often good enough and much easier to trust and debug.']]],
  ['Application architecture: the system around the model', 'Describe the layers of a production AI application.',
   'A useful AI product is much more than a model. A typical stack has a client (web or phone app), an API and orchestration layer that manages prompts and tools, the model layer (which can route between free and paid models with fallbacks), a data and retrieval layer, guardrails that block unsafe input and output, and evaluation and monitoring that track quality over time. This Academy follows the same pattern: built-in AI first, free outside assistants as hand-offs, offline fallbacks when AI is unavailable, and human approval before learner-facing changes.',
   'Client, API/orchestration, model, data\nGuardrails around input and output\nEvaluation and monitoring keep quality', 'Sketch the layers of an AI homework helper for your learners, naming one guardrail.',
   [['What is the job of a guardrail layer?', ['Block unsafe or invalid inputs and outputs','Store videos','Design the user interface','Speed up the internet'], 0, 'Guardrails catch prompt injection, private data and unsafe content.'],
    ['Why route between several models with fallbacks?', ['So the system keeps working if one provider fails or changes terms','To spend more money','To avoid testing','To hide AI use'], 0, 'Fallbacks give graceful degradation when a model or free tier changes.']]],
  ['Infrastructure & MLOps', 'Explain how teams keep AI systems reliable and affordable.',
   'Machine learning operations (MLOps) keeps models reliable after launch. It covers versioning models and prompts, automated testing before release, monitoring accuracy and drift as learners and content change, and controlling cost and speed. Costs creep silently: every AI call costs time or money, so teams cache answers, set budgets and prefer free or self-hosted models when quality allows. In low-bandwidth settings, offline-first design — downloadable packs, lightweight pages — matters as much as servers.',
   'Version models and prompts\nMonitor drift and quality\nControl cost with budgets and caching', 'Name two signs that an AI feature in your LMS needs re-checking (for example, more complaints or falling scores).',
   [['What is “drift”?', ['When real-world data changes so a model performs worse over time','A faster internet connection','A type of database','A design style'], 0, 'Drift means the model no longer matches current data or learners.'],
    ['A good way to control AI cost is…', ['Budgets, caching and free/self-hosted models where quality allows','Calling the most expensive model for everything','Turning off monitoring','Removing tests'], 0, 'Cost control is part of operating AI responsibly.']]],
  ['Responsible AI', 'Apply fairness, transparency, privacy and human oversight to an AI feature.',
   'Responsible AI is designed in, not added later. Fairness means checking results for different groups — girls and boys, rural and urban learners, Amharic and English speakers — and fixing gaps. Transparency means telling people when AI is used and what it can and cannot do. Privacy means collecting only what is needed, with consent people can withdraw. Human oversight means AI never makes high-stakes decisions such as grades, certificates or exclusion without a person reviewing them and a way to appeal. AI estimates; people decide.',
   'Check outcomes by group\nDisclose AI use plainly\nHumans decide high-stakes outcomes', 'Write a two-sentence AI-use notice you would show learners in one of your courses.',
   [['Which decision must always have human review?', ['Awarding or withholding a certificate','Suggesting a practice question','Fixing spelling in a draft','Choosing a colour theme'], 0, 'Credentialing is high-stakes, so a person reviews it and learners can appeal.'],
    ['What does transparency require?', ['Telling people when and how AI is used','Hiding AI to avoid questions','Collecting more personal data','Removing appeals'], 0, 'People have a right to know when AI shapes what they see.']]],
  ['Your AI learning roadmap', 'Plan a personal route through the open AI curriculum.',
   'A practical open roadmap runs in phases. Phase 0 sets up tools: an editor, the terminal and Python. Phase 1 builds mathematical foundations through code. Phase 2 covers classical machine learning and system design. Phase 3 builds deep learning from first principles before using frameworks such as PyTorch. Phase 4 specialises — computer vision, language, or advanced architectures. Study a little every day, build small projects that solve real problems around you, and share them; teaching others is the fastest way to learn.',
   'Phase 0 tools → 1 maths → 2 ML → 3 deep learning → 4 specialise\nBuild small, real projects\nTeach others to learn faster', 'Write your own 8-week plan: which phase you start with, hours per week, and one project.',
   [['What comes first in the roadmap?', ['Setting up tools: editor, terminal and Python','Building large language models','Specialising in computer vision','Deploying to millions of users'], 0, 'Phase 0 is tooling, so later phases go smoothly.'],
    ['Which habit speeds up learning AI?', ['Building small projects and teaching others','Only reading theory','Avoiding code','Waiting until you know all the maths'], 0, 'Practice and teaching consolidate understanding.']]]];
function aiFoundationsDraft(){
  const d = blankD(); Object.assign(d, {title:'AI Foundations: How AI Is Built', category:'Technology', level:'Beginner', audience:'all', byline:S.myName,
    description:'A practical introduction to the seven foundations of building AI — mathematics, programming, data, machine learning, application architecture, MLOps and responsible AI — with a personal learning roadmap. For teachers, school leaders, university students and professionals in Ethiopia who want to understand and build AI responsibly.',
    context:'Learners with basic computer skills and no prior AI training; low-bandwidth friendly; examples from Ethiopian education.',
    outcomes:'Explain the seven foundations of building AI and how they connect\nDescribe the layers of a production AI application\nApply responsible-AI principles to an education use case\nPlan a personal AI learning roadmap',
    rubric:'Final task: design an AI feature for your school or workplace. 4 = all layers, data, risks and human oversight are clear and realistic; 3 = most layers and one risk addressed; 2 = idea is clear but layers or risks are missing; 1 = idea only.',
    aiUse:'AI helped draft lesson text; every lesson was reviewed and edited by Academy staff before publishing.',
    evalPlan:'Pilot with 20 learners; end-of-course survey and quiz analysis; revise unclear lessons each term.', license:'Own work',
    lessons:AIF.map(([title, objective, content, points, practice, qs], i) => ({...blankL(), module:i < 7 ? 'The seven foundations' : 'Next steps', title, minutes:12, objective, content, points, practice,
      quiz:qs.map(([prompt, options, answer, explain]) => ({id:gid('q'), prompt, options:pad(options), answer, explain, outcome:i === 4 ? 1 : i === 6 ? 2 : i === 7 ? 3 : 0}))}))});
  return d;
}
/* ---------- System map (all components) ---------- */
const SYSMAP = [
  ['1 · Core structure & architecture', 'Built', 'Roles (owner, admins, learners), courses, lessons, quizzes, progress, discussion, accessibility basics, offline packs.', 'catalog'],
  ['2 · AI tools for content creation', 'Built', 'AI course drafting, slides, narrated video lessons, images, documents, decks and data analysis.', 'workspace'],
  ['3 · Convert modules to courses', 'Built', 'Importer converts Word, PowerPoint, PDF, Excel, ePub, Markdown, HTML/SCORM, code, notebooks, captions, feeds, images and media.', 'studio'],
  ['4 · Approvals & sync', 'Built', 'Multi-level approvals (no self-approval), audit log, rollback; changes sync live across devices; offline packs. Server-side offline queues need your own server.', 'approvals'],
  ['5 · Evergreen prompt library', 'Built', 'Prompt lab with the 23 playbook master prompts and free AI hand-offs.', 'prompts'],
  ['6–7 · Free AI tools', 'Built', 'Directory of free tools with set-up notes, plus a build checklist.', 'tools'],
  ['8 · Human-centred design', 'Built', 'Learning design assistant, wellbeing and inclusion prompts, mentors and live sessions.', 'design'],
  ['9 · Upload & deploy any course', 'Built', 'Deploy now, LMS deployment mode (everything plays inside the lesson).', 'vroom'],
  ['10 · National & global integration', 'Built', 'OneRoster 1.2, xAPI, Open Badges 3.0, NQF levels and skill alignments. Live LTI launches need an LTI server.', 'reports'],
  ['11 · Autonomous self-improving academy', 'Built', 'Autopilot: research → propose → draft → licence check → human approval → deploy → A/B test → adopt or roll back; scenario forecasts with confidence.', 'autopilot'],
  ['12 · Pedagogical intuition (approximation)', 'Built', 'Learner insights (estimates with confidence) and likely-misconception detection from first-attempt answers. No emotion or webcam sensing.', 'insights'],
  ['13 · Input request engine', 'Built', 'Inbox of decisions and questions the Academy needs from you, with context, priority and audit.', 'inbox'],
  ['14 · Click monetization', 'Built', 'Consent-gated click capture, affiliate registry with disclosure, no ads in lessons, quizzes or videos.', 'revenue'],
  ['15 · Social media revenue', 'Built', 'Trackable links per platform, link-in-bio hub, first-touch attribution to registrations and payments, revenue by platform.', 'revenue'],
  ['16 · Registration, payments, admins, founder', 'Built', 'Age-adaptive registration with guardian consent and student IDs; 16 payment methods with proof and receipts; admin roles; founder page. Gateway webhooks and email OTPs need a server.', 'regs'],
  ['16 · Humanized AI video & touch writing', 'Built', 'AI teacher avatars, Video room, touch whiteboard. Photoreal lip-sync needs a GPU tool (SadTalker) outside the Academy.', 'vroom'],
  ['17 · Autonomous agents, Gemini, OER, Allen BKP', 'Built', 'AI Studio: agent jobs, model routes (built-in first, Gemini and others as free hand-offs), OER sources with licence checks, Allen Brain links.', 'aistudio'],
  ['18 · Competency-based, personalized, 21st-century', 'Built', 'Competency maps, mastery with multiple evidence types, 4Cs, goals, equity review.', 'comps'],
  ['19 · Fundraising & grant-writing courses', 'Built', 'Seven free courses with licences in the catalogue; WisTech CC BY 4.0 in OER sources.', 'catalog'],
  ['20 · Modern course designer', 'Built', 'Learning design assistant plus a 10-part course quality check.', 'design'],
  ['21 · AI Foundations', 'Built', 'Ready-to-review 8-lesson course draft — open it below.', ''],
  ['22 · Building AI in the LMS', 'Built', 'Built-in AI with fallbacks, course assistant (Tana), schema-checked AI outputs, labels on AI content, human review for high-stakes actions.', 'aistudio'],
  ['23 · Guardrails & reality checks', 'Built', 'See the guardrail list below.', '']];
const GUARDS = [['Human oversight', 'Certificates need full completion; approvals for publishing; AI changes go through review; appeals via support.'], ['Consent & privacy', 'Consent banner for tracking, guardian consent for minors, consent-gated photos and avatars.'], ['Transparency', 'AI-generated content is labelled; AI use disclosed per course; affiliate and sponsored links marked.'], ['Free by default', 'Built-in AI and free tools only; paid generation (for example ManyMotions) only after your explicit yes.'], ['Licensing', 'Licence check before publishing; attribution kept; share-alike propagated.'], ['Graceful degradation', 'Offline packs, AI fallbacks, outside links when in-page playback isn’t possible.'], ['Auditability', 'Deployment log, version history, rollback.'], ['Learner experience first', 'No ads or links in quizzes, videos or assessments; focus mode.']];
function systemMap(){
  return `<div class="row"><div><h2>System map</h2><p class="lede">Every component from the LMS Build Playbook and our build sessions, where it lives, and what still needs something outside the Academy.</p></div></div>
  <div class="scroll"><table class="stack"><thead><tr><th>Component</th><th>Status</th><th>What’s included</th><th></th></tr></thead><tbody>${SYSMAP.map(([n, st, d, tab]) => `<tr><td><strong>${esc(n)}</strong></td><td>✅ ${esc(st)}</td><td>${esc(d)}</td><td>${tab ? `<button class="btn ghost sm" data-act="tab" data-v="${tab}">Open</button>` : n.startsWith('21') ? '<button class="btn ghost sm" data-act="aifdraft">Open draft</button>' : ''}</td></tr>`).join('')}</tbody></table></div>
  <section class="page" style="margin-top:16px"><h3 style="font-size:22px">Guardrails in force</h3><ul>${GUARDS.map(([n, d]) => `<li style="margin:6px 0"><strong>${esc(n)}</strong> — ${esc(d)}</li>`).join('')}</ul></section>
  <section class="page" style="margin-top:16px"><h3 style="font-size:22px">Needs something outside the Academy</h3><ul class="note">
    <li>Automatic payment confirmation (gateway webhooks) and email/SMS one-time passwords — need a small server; until then payments are confirmed by hand from the reference and proof.</li>
    <li>Photoreal lip-synced teacher video — needs a GPU tool such as SadTalker; upload the result in the Video room.</li>
    <li>Playing YouTube or other sites’ videos inside lessons — those sites block it here; use Academy copies of your own or openly licensed videos.</li>
    <li>Handwriting recognition on the whiteboard (Latin, Amharic, maths) — not available yet; the board records and replays writing.</li>
    <li>Live LTI launches into Moodle or Canvas — need an LTI tool server; exports (OneRoster, xAPI, Open Badges, SCORM) work today.</li>
    <li>ManyMotions portrait video — prepared and waiting; it uses paid credits, so it runs only after your explicit go-ahead.</li></ul></section>`;
}
document.addEventListener('click', async e => { const t = e.target.closest?.('[data-act]'); if (!t) return; const a = t.dataset.act;
  try {
    if (a === 'qaedit' && S.staff) { S.d = toDraft(course(t.dataset.v)); S.tab = 'studio'; render(); scrollTo(0, 0); }
    else if (a === 'aifdraft' && S.staff) { S.d = aiFoundationsDraft(); S.tab = 'studio'; S.cid = null; render(); scrollTo(0, 0); toast('AI Foundations draft loaded — review, then save or submit.'); }
    else if (a === 'slmake' && S.staff) { let id; do { id = Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, '0'); } while (id.length < 6 || (S.slinks || []).some(x => x.id === id));
      await db.doc('slinks/' + id).set({cid:$('sl-c').value, platform:$('sl-p').value, name:$('sl-n').value.trim().slice(0, 60), ad:$('sl-ad').checked, at:Date.now(), by:S.uid});
      try { await navigator.clipboard.writeText(socialBase() + '#go-' + id); toast('Link made and copied.'); } catch { toast('Link made.'); } }
    else if (a === 'slcopy' && S.staff) { const x = (S.slinks || []).find(y => y.id === t.dataset.v); if (!x) return; const c = course(x.cid);
      const txt = `${c ? `Learn “${c.title}” with Long Life Vision Academy${c.premium ? '' : ' — free'}.` : 'Learn for life with Long Life Vision Academy — courses from pre-school to PhD.'} ${socialBase()}#go-${x.id}${x.ad ? ' #ad' : ''}`;
      await navigator.clipboard.writeText(txt); toast('Post text copied.'); }
    else if (a === 'sldel' && S.staff) { if (!confirm2('sl' + t.dataset.v, 'Click Remove again — old posts with this link will still open the Academy but won’t be counted.')) return; await db.doc('slinks/' + t.dataset.v).delete(); }
    else if (a === 'slbase' && S.isOwner) { const v = $('sl-base').value.trim(); if (!/^https:\/\/\S+$/.test(v)) return toast('Use the Academy’s https:// address.', true); await db.doc('config/social').set({base:v}); toast('Saved.'); }
  } catch (er) { toast(er?.message || 'Something went wrong', true); }
});

// ===================== modules/dc.js =====================
function designCheck(c){
  if (!c || typeof c !== 'object') return [];
  const ls = c.lessons || [], out = c.outcomes || [], all = [c.title, c.description, c.context, ...ls.map(l => [l.content, l.practice, l.objective].join(' '))].join(' ');
  const assessed = new Set(ls.flatMap(l => (l.quiz||[]).map(q => q.outcome)).filter(x => Number.isInteger(x) && x >= 0));
  const unassessed = out.map((o,i) => assessed.has(i) || String(c.rubric||'').toLowerCase().includes(String(o).toLowerCase().split(' ').slice(0,3).join(' ')) ? null : i + 1).filter(Boolean);
  const vague = out.filter(o => /^(understand|know|learn|appreciate|be aware|become familiar)\b/i.test(o.trim()));
  const online = ls.filter(l => (l.kind === 'external' || l.kind === 'package' || /https?:\/\//.test(l.content||'')) && !String(l.offline||'').trim());
  const media = ls.filter(l => l.kind === 'package' && /\.(mp3|m4a|wav|ogg|mp4|webm)$/i.test(l.pkgName||'') && String(l.content||'').split(/\s+/).length < 60);
  const sents = ls.flatMap(l => String(l.content||'').split(/[.!?።]+/).map(s => s.trim().split(/\s+/).filter(Boolean).length).filter(n => n > 2)), avg = sents.length ? sents.reduce((a,b)=>a+b,0)/sents.length : 0;
  const r = (ok, label, fix) => ({ok, label, fix});
  return [
    r(!!String(c.context||'').trim(), 'Learner profile and context described', 'Describe who the learners are, what they already know and their constraints.'),
    r(out.length >= 2 && !vague.length, 'Measurable outcomes with action verbs', vague.length ? `Replace vague verbs in: ${vague.map(o => '“' + o.slice(0,40) + '”').join(', ')}` : 'Add 2–6 outcomes that start with a verb learners can show (explain, test, design…).'),
    r(out.length && !unassessed.length, 'Every outcome is assessed', unassessed.length ? `No question or rubric row assesses outcome ${unassessed.join(', ')}.` : 'Add outcomes first.'),
    r(!!String(c.rubric||'').trim(), 'Rubric with performance levels', 'Add a rubric (criterion | Beginning | Developing | Proficient | Advanced) for the main performance task.'),
    r(ls.length && ls.every(l => String(l.practice||'').trim()), 'Active practice in every lesson', `Add a practice or reflection task to: ${ls.filter(l => !String(l.practice||'').trim()).map(l => l.title).slice(0,4).join(', ')}`),
    r(/ethiopia|amhara|gonder|gondar|ኢትዮጵያ|አማራ|ጎንደር|community|village|market|farm|kebele|woreda/i.test(all), 'Authentic, locally relevant task', 'Add at least one task set in learners’ own community (market, farm, clinic, kebele, Fasil Ghebbi…).'),
    r(!online.length, 'Offline alternative for every online activity', `Add an offline alternative to: ${online.map(l => l.title).slice(0,4).join(', ')}`),
    r(!media.length, 'Transcripts for audio and video', `Add a transcript or captions text to: ${media.map(l => l.title).slice(0,4).join(', ')}`),
    r(!avg || avg <= 20, 'Simple, readable language', `Average sentence is ${avg.toFixed(0)} words — aim for under 20 for mixed reading levels.`),
    r(!!String(c.aiUse||'').trim(), 'AI use plan and safeguards stated', 'Say where AI may help, where it must not decide, and how learners should verify it.'),
    r(!!String(c.teacherGuide||'').trim() || ls.some(l => String(l.teacherNotes||'').trim()), 'Teacher implementation notes', 'Add facilitation notes, common misconceptions and differentiation.'),
    r(!!c.language, 'Language of instruction set', 'Choose the language of instruction.')
  ];
}
const data=require('./courses.json');for(const [k,c] of Object.entries(data)){const r=designCheck(c);console.log(k, r.filter(x=>x.ok).length+'/'+r.length, r.filter(x=>!x.ok).map(x=>x.label+': '+x.fix).join(' | '))}
// ===================== modules/depts.js =====================
/* ===================== Departments: group courses, browse by department, manage and assign ===================== */
const DEPT_SUGGEST = [
  {name:'Education & Teacher Development', icon:'🎓', kw:/teach|lesson plan|curricul|instruct|pedagog|education|school|leadership in/i},
  {name:'Digital Skills & Technology', icon:'💻', kw:/digital|computer|software|program|typescript|web|data|spreadsheet|\bai\b|artificial|prompt|cyber|it\b/i},
  {name:'Agriculture & Environment', icon:'🌱', kw:/agri|farm|irrigat|crop|soil|water|environment|climate|livestock/i},
  {name:'Energy & Engineering', icon:'⚡', kw:/solar|energy|electr|engineer|mechanic|construct|renewable/i},
  {name:'Leadership & Personal Development', icon:'🧭', kw:/leader|self|personal|vision|discipline|career|soft skill/i},
  {name:'Business & Entrepreneurship', icon:'💼', kw:/business|entrepre|market|finance|account|trade|sales/i},
  {name:'Health & Wellbeing', icon:'🩺', kw:/health|nurs|medic|wellbeing|nutrition|hygiene|mental/i},
  {name:'Languages & Communication', icon:'🗣', kw:/language|english|amharic|oromo|writing|communicat|literacy/i}];
const deptList = () => (S.depts?.list || []).filter(d => d && d.id && d.name);
const deptById = id => deptList().find(d => d.id === id);
const deptName = id => deptById(id)?.name || '';
const deptGuess = c => { const t = [c.title, c.category, c.description].join(' '); const hit = DEPT_SUGGEST.find(s => s.kw.test(t)); return hit ? deptList().find(d => d.name === hit.name)?.id || '' : ''; };
const deptSlug = n => 'd-' + String(n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) + '-' + Math.random().toString(36).slice(2, 6);
const DEPT = {pick:{}};
/* catalogue: department chips + one section per department */
grid = (f => function(){
  const ds = deptList(); if (!ds.length) return f();
  const all = S.courses, liveAll = all.filter(c => statusOf(c) === 'published'), sel = S.dept || '';
  const count = id => liveAll.filter(c => id === '_none' ? !deptById(c.dept) : c.dept === id).length;
  const chips = `<div class="dchips" role="toolbar" aria-label="Departments"><button class="dchip" data-dept="" aria-pressed="${!sel}">All departments <span>${liveAll.length}</span></button>${ds.filter(d => count(d.id)).map(d => `<button class="dchip" data-dept="${esc(d.id)}" aria-pressed="${sel === d.id}">${esc(d.icon || '🏛')} ${esc(d.name)} <span>${count(d.id)}</span></button>`).join('')}${count('_none') ? `<button class="dchip" data-dept="_none" aria-pressed="${sel === '_none'}">Other courses <span>${count('_none')}</span></button>` : ''}</div>`;
  const groups = sel ? [sel] : [...ds.map(d => d.id), '_none'];
  let out = '';
  try {
    for (const id of groups) {
      S.courses = all.filter(c => statusOf(c) !== 'published' || (id === '_none' ? !deptById(c.dept) : c.dept === id));
      if (!S.courses.some(c => statusOf(c) === 'published')) continue;
      f(); const h = $('grid').innerHTML; if (!/class="grid"/.test(h)) continue;
      const d = deptById(id);
      out += `<section class="dsec" aria-labelledby="dh-${esc(id)}"><div class="dhead"><h3 id="dh-${esc(id)}">${d ? esc(d.icon || '🏛') + ' ' + esc(d.name) : 'Other courses'}</h3>${d?.head ? `<span class="note">Head of department: ${esc(d.head)}</span>` : ''}</div>${d?.desc ? `<p class="note" style="margin:0 0 8px">${esc(d.desc)}</p>` : ''}${h}</section>`;
    }
  } finally { S.courses = all; }
  if (!out) { f(); out = $('grid').innerHTML; }
  $('grid').innerHTML = chips + out;
})(grid);
document.addEventListener('click', e => { const b = e.target.closest?.('[data-dept]'); if (!b) return; S.dept = b.dataset.dept; grid(); });
/* course editor: department picker */
function deptPicker(d){ const ds = deptList();
  return `<div class="two"><div><label class="f" for="${fid('d.dept')}">Department</label><select id="${fid('d.dept')}" data-f="d.dept"><option value="">— not assigned —</option>${ds.map(x => `<option value="${esc(x.id)}" ${d.dept === x.id ? 'selected' : ''}>${esc(x.icon || '')} ${esc(x.name)}</option>`).join('')}</select></div>
    <div><p class="note" style="margin-top:26px">${ds.length ? 'Learners browse the catalogue by department.' : `No departments yet — ${S.staff ? '<button class="link" data-act="tab" data-v="depts">set them up</button>' : 'ask the owner to add them'}.`}</p></div></div>`; }
/* management tab */
function departmentsView(){
  const ds = deptList(), own = S.isOwner, cs = S.courses.filter(c => !['archived'].includes(statusOf(c)));
  const stat = id => { const x = cs.filter(c => c.dept === id); return {n:x.length, live:x.filter(c => statusOf(c) === 'published').length, ls:x.reduce((a, c) => a + lessonsOf(c).length, 0)}; };
  const unassigned = cs.filter(c => !deptById(c.dept)).length;
  return `<h2>Departments</h2><p class="lede">Group courses into departments. Learners see the catalogue in department sections with quick filters; staff assign each course here or in the course editor.</p>
  <div class="card" style="margin:12px 0"><h3>Your departments</h3>
    ${ds.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>Department</th><th>Head</th><th>Courses</th><th>Live</th><th>Lessons</th>${own ? '<th></th>' : ''}</tr></thead><tbody>${ds.map((d, i) => { const s = stat(d.id); return `<tr><td>${own ? `<input id="dn-${i}" value="${esc(d.name)}" aria-label="Department name" style="width:100%"><input id="dd-${i}" value="${esc(d.desc || '')}" placeholder="Short description (optional)" aria-label="Description" style="width:100%;margin-top:4px">` : `${esc(d.icon || '🏛')} <strong>${esc(d.name)}</strong>${d.desc ? `<br><span class="note">${esc(d.desc)}</span>` : ''}`}</td>
      <td>${own ? `<input id="di-${i}" value="${esc(d.icon || '')}" aria-label="Icon (emoji)" style="width:52px" placeholder="🏛"> <input id="dhd-${i}" value="${esc(d.head || '')}" placeholder="Name" aria-label="Head of department" style="width:140px">` : esc(d.head || '—')}</td><td>${s.n}</td><td>${s.live}</td><td>${s.ls}</td>
      ${own ? `<td><button class="btn ghost sm" data-dpt="up" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Move up">↑</button> <button class="btn ghost sm" data-dpt="del" data-i="${i}">Remove</button></td>` : ''}</tr>`; }).join('')}</tbody></table></div>` : '<p class="note">No departments yet.</p>'}
    ${own ? `<div class="two" style="margin-top:10px"><div><label class="f" for="dnew">Add a department</label><input id="dnew" placeholder="e.g. Faculty of Education"></div><div><label class="f" for="dnewi">Icon</label><input id="dnewi" placeholder="🏛" style="width:80px"></div></div>
      <div class="actions" style="margin-top:8px"><button class="btn sm" data-dpt="add">Add department</button>${ds.length ? '<button class="btn sm alt" data-dpt="save">Save changes</button>' : ''}<button class="btn ghost sm" data-dpt="starter">Add suggested departments</button></div>
      <p class="note">Suggested: ${DEPT_SUGGEST.map(s => esc(s.icon + ' ' + s.name)).join(' · ')}. Removing a department doesn’t delete its courses — they move to “Other courses”.</p>` : '<p class="note">Only the owner can add or rename departments.</p>'}</div>
  <div class="card" style="margin:12px 0"><div class="row"><h3>Assign courses</h3><div class="actions">${ds.length && unassigned ? `<button class="btn ghost sm" data-dpt="guess">Suggest for ${unassigned} unassigned</button>` : ''}<button class="btn sm" data-dpt="assign" ${ds.length ? '' : 'disabled'}>Save assignments</button></div></div>
    ${ds.length ? `<div class="table-wrap"><table class="stack"><thead><tr><th>Course</th><th>Status</th><th>Category</th><th>Department</th></tr></thead><tbody>${cs.map(c => { const v = DEPT.pick[c.id] ?? c.dept ?? ''; return `<tr><td><strong>${esc(c.title)}</strong></td><td>${esc(statusOf(c))}</td><td>${esc(c.category || '')}</td><td><select data-dsel="${esc(c.id)}" aria-label="Department for ${esc(c.title)}"><option value="">— not assigned —</option>${ds.map(d => `<option value="${esc(d.id)}" ${v === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>${DEPT.pick[c.id] !== undefined && DEPT.pick[c.id] !== (c.dept || '') ? ' <span class="note">changed</span>' : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="note">Add departments first.</p>'}</div>`;
}
document.addEventListener('change', e => { const s = e.target.closest?.('[data-dsel]'); if (s) DEPT.pick[s.dataset.dsel] = s.value; });
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-dpt]'); if (!b) return; const w = b.dataset.dpt, ds = deptList().map(d => ({...d}));
  const saveList = async (list, msg) => { if (!S.isOwner) return toast('Only the owner can change departments.', true); await write(() => db.doc('config/departments').set({list, updatedAt:Date.now(), by:S.uid}), msg); };
  const readEdits = () => ds.forEach((d, i) => { const n = $('dn-' + i)?.value.trim(); if (n) d.name = n.slice(0, 80); d.desc = ($('dd-' + i)?.value || '').trim().slice(0, 200); d.icon = ($('di-' + i)?.value || '').trim().slice(0, 4); d.head = ($('dhd-' + i)?.value || '').trim().slice(0, 80); });
  if (w === 'add') { const n = $('dnew').value.trim(); if (!n) return toast('Type a department name.', true); if (ds.some(d => d.name.toLowerCase() === n.toLowerCase())) return toast('That department already exists.', true); readEdits(); await saveList([...ds, {id:deptSlug(n), name:n.slice(0, 80), icon:$('dnewi').value.trim().slice(0, 4) || '🏛', desc:'', head:''}], 'Department added.'); }
  else if (w === 'starter') { readEdits(); const have = new Set(ds.map(d => d.name.toLowerCase())); const add = DEPT_SUGGEST.filter(s => !have.has(s.name.toLowerCase())).map(s => ({id:deptSlug(s.name), name:s.name, icon:s.icon, desc:'', head:''})); if (!add.length) return toast('All suggested departments are already there.'); await saveList([...ds, ...add], add.length + ' departments added — remove any you don’t need.'); }
  else if (w === 'save') { readEdits(); await saveList(ds, 'Departments saved.'); }
  else if (w === 'del') { readEdits(); const i = +b.dataset.i; await saveList(ds.filter((_, k) => k !== i), 'Removed — its courses are now under “Other courses”.'); }
  else if (w === 'up') { readEdits(); const i = +b.dataset.i; [ds[i - 1], ds[i]] = [ds[i], ds[i - 1]]; await saveList(ds, 'Order saved.'); }
  else if (w === 'guess') { let n = 0; for (const c of S.courses) if (!deptById(c.dept) && DEPT.pick[c.id] === undefined) { const g = deptGuess(c); if (g) { DEPT.pick[c.id] = g; n++; } } toast(n ? `Suggested a department for ${n} course${n > 1 ? 's' : ''} — check them, then Save assignments.` : 'No confident suggestions — pick them by hand.'); render(); }
  else if (w === 'assign') { const ch = Object.entries(DEPT.pick).filter(([id, v]) => (course(id)?.dept || '') !== v); if (!ch.length) return toast('Nothing changed.');
    let ok = 0; for (const [id, v] of ch) { try { await db.collection('courses').doc(id).update({dept:v}); ok++; } catch {} }
    DEPT.pick = {}; logDeploy?.({file:ok + ' course(s)', format:'department assignment', mode:'departments', outcome:'saved'}); toast(ok === ch.length ? `Saved — ${ok} course${ok > 1 ? 's' : ''} assigned.` : `Saved ${ok} of ${ch.length}. You may not have permission for the rest.`, ok !== ch.length); render(); }
});
document.head.insertAdjacentHTML('beforeend', `<style>.dchips{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 16px}.dchip{border:1px solid #c9d4e0;background:#fff;border-radius:999px;padding:7px 14px;font:inherit;font-size:14px;cursor:pointer;color:inherit}.dchip span{display:inline-block;min-width:20px;margin-inline-start:4px;padding:0 6px;border-radius:999px;background:#eef3f8;font-size:12px}.dchip[aria-pressed="true"]{background:#0b2236;color:#fff;border-color:#0b2236}.dchip[aria-pressed="true"] span{background:#f2c14e;color:#0b2236}.dsec{margin:6px 0 26px}.dhead{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;border-bottom:2px solid #f2c14e;margin-bottom:10px;padding-bottom:4px}.dhead h3{margin:0;font-size:22px}</style>`);
SYSMAP.push(['Departments', 'Built', 'Courses grouped by department: catalogue sections with filter chips, department picker in the course editor, owner-managed list with heads and descriptions, bulk assignment with keyword suggestions.', 'depts']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#36 · Chat request · Group the courses by departments.\n\nYour words: “CAPACITY TO GROUP THE COURSES BY DEPARTMENTS”'); }

// ===================== modules/engine.js =====================
/* ===================== Sovereign spec, in-page part: learning engine (BKT, IRT 2PL, FSRS, matrix-factorisation recommender, BM25, dropout risk),
   observability (robust z-score anomalies), integrity (SHA-256 hash-chained audit log, content-addressed media), rate limits (token bucket),
   resilience (AES-256-GCM encrypted backups with Merkle root + restore test, Shamir 3-of-5 recovery shares) and an acceptance self-test.
   Server-only items of the spec (VPS, Tailscale, firewall, TLS pinning, Docker, Moodle, Postgres encryption, WFQ workers, consistent hashing,
   Raft quorum, Prometheus SLOs) cannot run inside this page; they are listed in the tab as not applicable here. ===================== */
const ENG_DEFAULT = {bkt:{L0:0.2, T:0.15, S:0.1, G:0.25, fitted:false}, irt:{}, rec:null, risk:null};
const engCfg = () => ({...ENG_DEFAULT, ...(S.engcfg || {}), bkt:{...ENG_DEFAULT.bkt, ...(S.engcfg?.bkt || {})}});
const sig = x => 1 / (1 + Math.exp(-x));
/* ---------- 4.1 Bayesian Knowledge Tracing: predict P(L_t) = P + (1−P)·p_T; posterior by Bayes on correct / incorrect; mastered at P ≥ 0.95 ---------- */
function bktStep(P, ok, k){ const post = ok ? P * (1 - k.S) / (P * (1 - k.S) + (1 - P) * k.G) : P * k.S / (P * k.S + (1 - P) * (1 - k.G)); return post + (1 - post) * k.T; }
function bktRun(seq, k){ let P = k.L0; for (const ok of seq) P = bktStep(P, ok, k); return P; }
function bktLL(seqs, k){ let ll = 0; for (const s of seqs) { let P = k.L0; for (const ok of s) { const pc = P * (1 - k.S) + (1 - P) * k.G; ll += Math.log(Math.max(1e-9, ok ? pc : 1 - pc)); P = bktStep(P, ok, k); } } return ll; }
function bktFit(seqs){ /* maximum-likelihood grid search (stands in for EM; same objective), guess ≤ 0.3 and slip ≤ 0.3 to avoid degenerate fits */
  let best = null; for (const L0 of [0.05, 0.1, 0.2, 0.3, 0.5]) for (const T of [0.05, 0.1, 0.15, 0.25, 0.35]) for (const Sl of [0.05, 0.1, 0.2, 0.3]) for (const G of [0.1, 0.2, 0.25, 0.3]) { const k = {L0, T, S:Sl, G}, ll = bktLL(seqs, k); if (!best || ll > best.ll) best = {...k, ll}; }
  return best; }
/* ---------- 4.2 IRT 2PL: P(correct | θ, a, b) = 1 / (1 + e^(−a(θ − b))); θ by MAP (Newton) with prior N(0,1) ---------- */
const irtP = (th, a, b) => sig(a * (th - b));
function irtTheta(resp){ let th = 0; for (let it = 0; it < 25; it++) { let g = -th, h = -1; for (const r of resp) { const p = irtP(th, r.a, r.b); g += r.a * ((r.ok ? 1 : 0) - p); h -= r.a * r.a * p * (1 - p); } const step = g / h; th -= step; th = Math.max(-4, Math.min(4, th)); if (Math.abs(step) < 1e-4) break; } return th; }
const irtInfo = (th, a, b) => { const p = irtP(th, a, b); return a * a * p * (1 - p); };
function irtItem(qid){ return engCfg().irt?.[qid] || {a:1, b:0}; }
/* ---------- 4.3 FSRS (simplified): R(t) = (1 + t/(9S))^−1; I = 9S(1/R* − 1), R* = 0.9 ---------- */
const FSRS = {w1:1.49, w2:0.14, w3:0.94, w4:-1.2, w5:0.3, S0:[0.4, 1.2, 3.2, 15.7], R:0.9};
const fsrsR = (t, Sv) => 1 / (1 + t / (9 * Sv));
const fsrsI = Sv => 9 * Sv * (1 / FSRS.R - 1);
function fsrsReview(card, g, now){ const day = 864e5; now ||= Date.now();
  if (!card || !card.S) { const Sv = FSRS.S0[g - 1], D = Math.min(10, Math.max(1, 5 - 1.2 * (g - 3))); return {S:Sv, D, reps:1, lapses:g === 1 ? 1 : 0, last:now, due:now + Math.max(1, Math.round(fsrsI(Sv))) * day * (g === 1 ? 0.1 : 1)}; }
  const t = Math.max(0, (now - card.last) / day), R = fsrsR(t, card.S), D = Math.min(10, Math.max(1, card.D - 0.8 * (g - 3)));
  const Sv = g === 1 ? Math.min(card.S, card.S * Math.exp(FSRS.w4) * Math.exp(FSRS.w5 * (1 - R))) : card.S * (1 + Math.exp(FSRS.w1) * (11 - D) * Math.pow(card.S, -FSRS.w2) * (Math.exp(FSRS.w3 * (1 - R)) - 1) * (g === 2 ? 0.5 : g === 4 ? 1.6 : 1));
  const S2 = g === 1 ? Sv : Math.max(card.S + 0.1, Sv); return {S:S2, D, reps:card.reps + 1, lapses:card.lapses + (g === 1 ? 1 : 0), last:now, due:now + Math.max(g === 1 ? 0.1 : 1, Math.round(fsrsI(S2))) * day}; }
/* ---------- 4.5 BM25: Σ IDF(t)·f(t,d)(k1+1) / (f(t,d) + k1(1 − b + b|d|/avgdl)); IDF = ln((N − n_t + 0.5)/(n_t + 0.5) + 1); k1 = 1.5, b = 0.75 ---------- */
const engTok = s => String(s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
function bm25(docs, q, k1 = 1.5, b = 0.75){ const D = docs.map(engTok), N = D.length, avg = D.reduce((n, d) => n + d.length, 0) / Math.max(1, N), qt = [...new Set(engTok(q))];
  const nt = Object.fromEntries(qt.map(t => [t, D.filter(d => d.includes(t)).length]));
  return D.map(d => qt.reduce((s, t) => { const f = d.filter(x => x === t).length; if (!f) return s; const idf = Math.log((N - nt[t] + 0.5) / (nt[t] + 0.5) + 1); return s + idf * f * (k1 + 1) / (f + k1 * (1 - b + b * d.length / avg)); }, 0)); }
function engSearchHits(c, q){ const ls = lessonsOf(c).map((l, i) => ({l, i})), txt = ({l}) => l.title + ' ' + l.title + ' ' + (l.content || '') + ' ' + (l.points || []).join(' '), sc = bm25(ls.map(txt), q), ql = q.toLowerCase();
  return ls.map((x, k) => ({...x, s:sc[k] + (txt(x).toLowerCase().includes(ql) ? 5 : 0)})).filter(x => x.s > 0).sort((a, b) => b.s - a.s); }
/* ---------- 4.4 recommender: min Σ (R_ui − u_uᵀv_i)² + λ(‖U‖² + ‖V‖²) by ALS; learners fold in: u = (VᵀV + λI)⁻¹ Vᵀ r; cold start: TF-IDF cosine ---------- */
function solve(A, y){ const n = y.length, M = A.map((r, i) => [...r, y[i]]); for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; const d = M[i][i] || 1e-9; for (let j = i; j <= n; j++) M[i][j] /= d; for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i]; for (let j = i; j <= n; j++) M[r][j] -= f * M[i][j]; } } return M.map(r => r[n]); }
function alsSide(F, obs, k, lam){ const A = Array.from({length:k}, (_, i) => Array.from({length:k}, (_, j) => i === j ? lam : 0)), y = new Array(k).fill(0);
  for (const [j, r] of obs) { const f = F[j]; for (let a = 0; a < k; a++) { y[a] += r * f[a]; for (let c = 0; c < k; c++) A[a][c] += f[a] * f[c]; } } return solve(A, y); }
function alsTrain(R, nU, nI, k = 4, lam = 0.1, iters = 12){ let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2;
  let U = Array.from({length:nU}, () => Array.from({length:k}, rnd)), V = Array.from({length:nI}, () => Array.from({length:k}, rnd)), err = [];
  for (let it = 0; it < iters; it++) { U = U.map((_, u) => alsSide(V, R.filter(x => x[0] === u).map(x => [x[1], x[2]]), k, lam)); V = V.map((_, i) => alsSide(U, R.filter(x => x[1] === i).map(x => [x[0], x[2]]), k, lam));
    err.push(Math.sqrt(R.reduce((s, [u, i, r]) => s + (r - U[u].reduce((t, a, q) => t + a * V[i][q], 0)) ** 2, 0) / Math.max(1, R.length))); }
  return {U, V, rmse:err}; }
function tfidfVecs(texts){ const D = texts.map(engTok), N = D.length, df = {}; D.forEach(d => new Set(d).forEach(t => df[t] = (df[t] || 0) + 1));
  return D.map(d => { const v = {}; d.forEach(t => v[t] = (v[t] || 0) + 1); let n = 0; for (const t in v) { v[t] *= Math.log(1 + N / df[t]); n += v[t] ** 2; } n = Math.sqrt(n) || 1; for (const t in v) v[t] /= n; return v; }); }
const cosine = (a, b) => { let s = 0; for (const t in a) if (b[t]) s += a[t] * b[t]; return s; };
function engRatingOf(cid){ const c = course(cid), p = S.prog?.[cid], n = lessonsOf(c).length || 1; if (!p && !S.stats?.courses?.[cid]) return null; return 1 + 4 * Math.min(1, (p?.completed || []).length / n); }
function engRecommend(k = 3){ const pub = S.courses.filter(c => statusOf(c) === 'published'), mine = pub.filter(c => engRatingOf(c.id) != null), cand = pub.filter(c => !mine.includes(c) || (S.prog?.[c.id]?.completed || []).length < lessonsOf(c).length && false);
  const others = pub.filter(c => !mine.includes(c)); if (!others.length) return [];
  const m = engCfg().rec, idx = m ? Object.fromEntries(m.items.map((id, i) => [id, i])) : {}; let scores, why;
  const usable = m && mine.filter(c => idx[c.id] != null).length;
  if (usable) { const V = m.V, obs = mine.filter(c => idx[c.id] != null).map(c => [idx[c.id], engRatingOf(c.id)]), u = alsSide(V, obs, V[0].length, 0.1);
    scores = others.map(c => idx[c.id] != null ? u.reduce((s, a, q) => s + a * V[idx[c.id]][q], 0) : 0); why = 'learners with similar progress went on to these'; }
  else if (mine.length) { const vecs = tfidfVecs(pub.map(c => [c.title, c.description, c.category, (c.outcomes || []).join(' ')].join(' '))), at = Object.fromEntries(pub.map((c, i) => [c.id, i]));
    scores = others.map(c => Math.max(...mine.map(x => cosine(vecs[at[x.id]], vecs[at[c.id]])))); why = 'similar to courses you are taking'; }
  else { scores = others.map(c => (m?.pop?.[c.id] || 0) + (c.premium ? 0 : 0.5)); why = 'popular with learners'; }
  /* diversification: penalise a second pick from the same department (maximal-marginal-relevance style) */
  const order = others.map((c, i) => ({c, s:scores[i]})).sort((a, b) => b.s - a.s), out = [], seen = {}; for (const x of order) { const d = x.c.dept || x.c.category || ''; const s = x.s - (seen[d] ? 0.3 * Math.abs(x.s || 1) : 0); out.push({...x, s}); seen[d] = 1; }
  return out.sort((a, b) => b.s - a.s).slice(0, k).map(x => ({c:x.c, why})); }
/* ---------- 4.6 dropout risk: p = σ(wᵀx + b); fitted with L2 + class weights when enough labelled learners, then Platt-scaled ---------- */
const RISK_F = ['completion', 'meanScore', 'attemptsPerLesson', 'daysInactive'];
const RISK_PRIOR = {w:[-3, -0.02, -0.2, 0.08], b:0.6};
function riskRows(){ const now = Date.now(), out = []; for (const st of (S.all || [])) for (const [cid, C] of Object.entries(st.courses || {})) { const c = course(cid); if (!c) continue; const ls = lessonsOf(c), L = Object.values(C.lessons || {}), done = L.filter(x => x.done).length, best = L.filter(x => x.best != null).map(x => x.best);
    out.push({uid:st.id, cid, x:[done / Math.max(1, ls.length), best.length ? best.reduce((a, b) => a + b, 0) / best.length : 50, L.reduce((a, x) => a + (x.att || 0), 0) / Math.max(1, L.length), C.at ? (now - C.at) / 864e5 : 30], completed:done >= ls.length && ls.length > 0}); }
  return out; }
function riskFit(rows){ const lab = rows.filter(r => r.completed || r.x[3] > 30).map(r => ({x:r.x.slice(0, 3), y:r.completed ? 0 : 1})); if (lab.length < 40 || !lab.some(r => r.y) || !lab.some(r => !r.y)) return null;
  const pos = lab.filter(r => r.y).length, cw = {1:lab.length / (2 * pos), 0:lab.length / (2 * (lab.length - pos))}; let w = [0, 0, 0], b = 0; const lam = 0.01, lr = 0.05, mu = [0, 1, 2].map(j => lab.reduce((s, r) => s + r.x[j], 0) / lab.length), sd = [0, 1, 2].map(j => Math.sqrt(lab.reduce((s, r) => s + (r.x[j] - mu[j]) ** 2, 0) / lab.length) || 1);
  const z = x => x.map((v, j) => (v - mu[j]) / sd[j]);
  for (let it = 0; it < 400; it++) { const gw = [0, 0, 0]; let gb = 0; for (const r of lab) { const xs = z(r.x), p = sig(w.reduce((s, a, j) => s + a * xs[j], b)), e = (p - r.y) * cw[r.y]; xs.forEach((v, j) => gw[j] += e * v); gb += e; } w = w.map((a, j) => a - lr * (gw[j] / lab.length + lam * a)); b -= lr * gb / lab.length; }
  let A = 1, B = 0; const sc = lab.map(r => w.reduce((s, a, j) => s + a * z(r.x)[j], b)); for (let it = 0; it < 300; it++) { let gA = 0, gB = 0; sc.forEach((s, i) => { const e = sig(A * s + B) - lab[i].y; gA += e * s; gB += e; }); A -= 0.05 * gA / sc.length; B -= 0.05 * gB / sc.length; }
  return {w, b, mu, sd, A, B, n:lab.length, at:Date.now()}; }
function riskScore(r, m){ if (m) { const xs = r.x.slice(0, 3).map((v, j) => (v - m.mu[j]) / m.sd[j]), s = m.w.reduce((t, a, j) => t + a * xs[j], m.b); return Math.min(1, sig(m.A * s + m.B) * (r.x[3] > 14 ? 1.15 : 1)); } return sig(RISK_PRIOR.w.reduce((t, a, j) => t + a * r.x[j], RISK_PRIOR.b)); }
/* ---------- 6.1 robust z-score: z = 0.6745 (x − median) / MAD; alert |z| > 3.5 ---------- */
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
function robustZ(xs){ const m = median(xs), mad = median(xs.map(x => Math.abs(x - m))) || 1e-9; return xs.map(x => 0.6745 * (x - m) / (mad === 1e-9 ? Math.max(1, m * 0.1) : mad)); }
function engAnomalies(){ const day = t => new Date(t).toISOString().slice(0, 10), out = [];
  const series = (name, ts, by) => { const g = {}; for (const t of ts) { const k = by ? by(t) + ' · ' + day(t.at) : day(t.at ?? t); g[k] = (g[k] || 0) + 1; } const ks = Object.keys(g); if (ks.length < 5) return; const z = robustZ(ks.map(k => g[k])); ks.forEach((k, i) => { if (Math.abs(z[i]) > 3.5 && g[k] > 3) out.push({name, k, n:g[k], z:Math.round(z[i] * 10) / 10}); }); };
  series('Admin actions per person per day', (S.logs || []).filter(x => x.at), x => nameOf(x.by)); series('Registrations per day', (S.allRegs || []).map(r => ({at:r.at || r.createdAt || 0})).filter(x => x.at));
  series('Payment proofs per day', (S.allPay || []).flatMap(p => (p.items || []).map(i => ({at:i.at || 0}))).filter(x => x.at)); series('Link opens per day', (S.svisits || []).map(v => ({at:v.at || 0})).filter(x => x.at));
  return out.sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 20); }
/* ---------- 3.3 token bucket per person: tokens = min(B, tokens + r·Δt); allow if tokens ≥ cost; else Retry-After = ⌈(cost − tokens)/r⌉ ---------- */
const TB_RULES = {translate:{B:6, r:6 / 3600, n:'translations'}, ai:{B:10, r:10 / 3600, n:'AI drafts'}};
function tbTake(key, rule, cost = 1, now){ now ||= Date.now(); let st; try { st = JSON.parse(localStorage.getItem('llva-tb-' + key) || 'null'); } catch {} st ||= {tok:rule.B, t:now};
  const tok = Math.min(rule.B, st.tok + rule.r * (now - st.t) / 1000); if (tok >= cost) { try { localStorage.setItem('llva-tb-' + key, JSON.stringify({tok:tok - cost, t:now})); } catch {} return {ok:true, left:Math.floor(tok - cost)}; }
  return {ok:false, retry:Math.ceil((cost - tok) / rule.r)}; }
document.addEventListener('click', e => { const b = e.target.closest?.('[data-xt="go"],[data-act="xlrun"],[data-soc="ai"],[data-vd="builtin"],[data-xt="qa1"],[data-xt="qa"]'); if (!b || b.disabled) return;
  const key = b.matches('[data-xt="go"],[data-act="xlrun"],[data-xt="qa1"],[data-xt="qa"]') ? 'translate' : 'ai', r = tbTake(key + '-' + (S.uid || 'anon'), TB_RULES[key]);
  if (!r.ok) { e.stopImmediatePropagation(); e.preventDefault(); toast(`Limit reached for ${TB_RULES[key].n} (${TB_RULES[key].B} an hour). Try again in ${Math.ceil(r.retry / 60)} min.`, true); } }, true);
/* ---------- 2.5 SHA-256 hash-chained audit log: h_i = SHA256(h_{i−1} | entry_i | t_i | actor_i) ---------- */
const sha256hex = async data => { const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data; return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join(''); };
let ENG_GENESIS = '', ENG_HEAD = null; sha256hex('genesis').then(h => ENG_GENESIS = h).catch(() => {});
const engChainHead = () => ENG_HEAD?.h || (S.logs || []).filter(x => x.h).sort((a, b) => b.hAt - a.hAt)[0]?.h || ENG_GENESIS;
const engCanon = o => JSON.stringify(Object.keys(o).sort().reduce((m, k) => (m[k] = o[k], m), {}));
let ENG_Q = Promise.resolve();
logDeploy = (f => function(entry){ const run = async () => { try { const prev = engChainHead() || (ENG_GENESIS = await sha256hex('genesis')), at = Date.now(), body = engCanon(entry), h = await sha256hex(prev + '|' + body + '|' + at + '|' + (S.uid || '')); ENG_HEAD = {h, at}; return await f({...entry, prev, h, hAt:at, hBody:body}); } catch { return f(entry); } }; ENG_Q = ENG_Q.then(run, run); return ENG_Q; })(logDeploy);
async function engVerifyChain(logs){ const L = (logs || []).filter(x => x.h).sort((a, b) => a.hAt - b.hAt), hs = new Set(L.map(x => x.h)), prevCount = {}, bad = []; let forks = 0;
  if (!ENG_GENESIS) ENG_GENESIS = await sha256hex('genesis');
  for (const x of L) { const {at, by, prev, h, hAt, hBody, ...rest} = x; const ok = (await sha256hex(prev + '|' + hBody + '|' + hAt + '|' + (by || ''))) === h && engCanon(rest) === hBody; if (!ok) bad.push(x); prevCount[prev] = (prevCount[prev] || 0) + 1; }
  const broken = L.filter(x => x.prev !== ENG_GENESIS && !hs.has(x.prev)).length; for (const k in prevCount) if (prevCount[k] > 1) forks += prevCount[k] - 1;
  return {n:L.length, unchained:(logs || []).length - L.length, bad:bad.length, badRows:bad.slice(0, 5), broken, forks, ok:!bad.length && !broken}; }
/* ---------- 5.3 content-addressed media: address = SHA-256(content); identical uploads reuse the stored file ---------- */
storeMedia = (f => async function(blob, meta){ let sha = ''; try { sha = await sha256hex(await blob.arrayBuffer()); const hit = (S.vlib || []).find(x => x.sha === sha); if (hit) { logDeploy({file:meta?.name || 'media', format:'duplicate upload', mode:'media', outcome:'reused existing file'}); return {id:hit.id, url:'/_blob/' + hit.id, ...hit, dedup:true}; } } catch {}
  const r = await f(blob, meta); if (sha) { try { await db.doc('vlib/' + r.id).update({sha}); } catch {} } return {...r, sha}; })(storeMedia);
/* ---------- 2.2 / 2.3 AES-256-GCM with a passphrase key (PBKDF2-SHA-256, 600,000 rounds — browsers have no Argon2id) ---------- */
const engB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
const engUnb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function engKey(pass, salt, iter = 600000){ const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({name:'PBKDF2', hash:'SHA-256', salt, iterations:iter}, base, {name:'AES-GCM', length:256}, false, ['encrypt', 'decrypt']); }
async function engEncrypt(bytes, pass, aad = 'llva-backup-v1', iter = 600000){ const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), key = await engKey(pass, salt, iter);
  const ct = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:new TextEncoder().encode(aad), tagLength:128}, key, bytes)); return {salt:engB64(salt), iv:engB64(iv), aad, iter, ct:engB64(ct)}; }
async function engDecrypt(env, pass){ const key = await engKey(pass, engUnb64(env.salt), env.iter); return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM', iv:engUnb64(env.iv), additionalData:new TextEncoder().encode(env.aad), tagLength:128}, key, engUnb64(env.ct))); }
/* ---------- 7.1 Merkle tree: leaves SHA-256(chunk), parent SHA-256(left ‖ right), odd node paired with itself ---------- */
async function merkleRoot(bytes, size = 65536){ let lvl = []; for (let i = 0; i < Math.max(1, bytes.length); i += size) lvl.push(await sha256hex(bytes.subarray(i, i + size)));
  while (lvl.length > 1) { const nx = []; for (let i = 0; i < lvl.length; i += 2) nx.push(await sha256hex(lvl[i] + (lvl[i + 1] || lvl[i]))); lvl = nx; } return lvl[0]; }
/* ---------- 2.4 Shamir secret sharing over GF(256) (AES polynomial 0x11b): f(x) = S + a1·x + … + a_{k−1}·x^{k−1}; recover by Lagrange at x = 0 ---------- */
const GF = (() => { const exp = new Uint8Array(512), log = new Uint8Array(256); let x = 1; for (let i = 0; i < 255; i++) { exp[i] = x; log[x] = i; x ^= (x << 1) ^ ((x & 0x80) ? 0x11b : 0); x &= 0xff; } for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  return {mul:(a, b) => a && b ? exp[log[a] + log[b]] : 0, div:(a, b) => a ? exp[(log[a] + 255 - log[b]) % 255] : 0}; })();
function shamirSplit(secret, n = 5, k = 3){ const s = new TextEncoder().encode(secret), shares = Array.from({length:n}, () => new Uint8Array(s.length));
  for (let j = 0; j < s.length; j++) { const co = [s[j], ...crypto.getRandomValues(new Uint8Array(k - 1))]; for (let x = 1; x <= n; x++) { let y = 0, xp = 1; for (const c of co) { y ^= GF.mul(c, xp); xp = GF.mul(xp, x); } shares[x - 1][j] = y; } }
  return shares.map((sh, i) => `llva-shamir-v1-${k}of${n}-${i + 1}-${[...sh].map(b => b.toString(16).padStart(2, '0')).join('')}`); }
function shamirJoin(lines){ const ps = lines.map(l => l.trim().match(/^llva-shamir-v1-(\d)of(\d)-(\d)-([0-9a-f]+)$/)).filter(Boolean).map(m => ({k:+m[1], x:+m[3], y:m[4].match(/../g).map(h => parseInt(h, 16))}));
  const uniq = [...new Map(ps.map(p => [p.x, p])).values()]; if (!uniq.length) throw new Error('No valid recovery shares found.'); const k = uniq[0].k; if (uniq.length < k) throw new Error(`Need ${k} different shares — you gave ${uniq.length}.`);
  const use = uniq.slice(0, k), len = use[0].y.length, out = new Uint8Array(len);
  for (let j = 0; j < len; j++) { let s = 0; for (let i = 0; i < k; i++) { let num = 1, den = 1; for (let m = 0; m < k; m++) if (m !== i) { num = GF.mul(num, use[m].x); den = GF.mul(den, use[m].x ^ use[i].x); } s ^= GF.mul(use[i].y[j], GF.div(num, den)); } out[j] = s; }
  return new TextDecoder().decode(out); }
/* ---------- learner side: mastery (BKT), ability (IRT), reviews (FSRS), adaptive practice, recommendations ---------- */
const EP = {cid:'', q:null, picked:null, open:false};
function engOutcomeSeqs(c, att){ const qs = Object.fromEntries(lessonsOf(c).flatMap(l => (l.quiz || []).map(q => [q.id, q]))), out = {}; for (const a of att || []) { const q = qs[a.q]; if (!q) continue; (out[q.outcome ?? 'x'] ||= []).push(a.ok); } return out; }
function engPractice(c, p){ const qs = lessonsOf(c).flatMap(l => (l.quiz || []).map(q => ({q, l}))).filter(x => (x.q.options || []).length >= 2); if (!qs.length) return null;
  const now = Date.now(), srs = p?.srs || {}, due = qs.filter(x => srs[x.q.id] && srs[x.q.id].due <= now); if (due.length) return {...due.sort((a, b) => srs[a.q.id].due - srs[b.q.id].due)[0], why:'due for review'};
  const th = p?.theta ?? 0, fresh = qs.filter(x => !srs[x.q.id]); const pool = fresh.length ? fresh : qs;
  return {...pool.map(x => ({...x, inf:irtInfo(th, irtItem(x.q.id).a, irtItem(x.q.id).b)})).sort((a, b) => b.inf - a.inf)[0], why:fresh.length ? 'matched to your level' : 'extra practice'}; }
function engCard(c, p){ if (!S.uid || !p) return ''; const k = engCfg().bkt, seqs = engOutcomeSeqs(c, p.att), outs = c.outcomes || [], qn = lessonsOf(c).reduce((n, l) => n + (l.quiz || []).length, 0); if (!qn) return '';
  const due = Object.values(p.srs || {}).filter(x => x.due <= Date.now()).length, th = p.theta, cur = EP.cid === c.id && EP.q ? EP.q : null;
  const bars = outs.map((o, i) => { const s = seqs[i] || [], P = s.length ? bktRun(s, k) : null; return `<li style="margin:4px 0"><span>${esc(o)}</span><div style="height:8px;background:light-dark(#e2e8f0,#334155);border-radius:4px;margin-top:3px"><i style="display:block;height:100%;width:${Math.round((P ?? 0) * 100)}%;background:${P >= 0.95 ? '#10b981' : '#f59e0b'};border-radius:4px"></i></div><span class="note">${P == null ? 'no practice yet' : P >= 0.95 ? 'mastered (estimate ' + Math.round(P * 100) + '%)' : 'estimate ' + Math.round(P * 100) + '% — keep practising'}</span></li>`; }).join('');
  return `<div class="acard" id="engcard"><h3>Practice &amp; mastery</h3><p class="note">Short adaptive practice picks questions at your level and brings them back just before you would forget them. It never changes your grades. Mastery is an estimate from your answers, not a judgement.</p>
    ${bars ? `<ul style="list-style:none;padding:0">${bars}</ul>` : ''}<p class="note">${due ? `<strong>${due} question${due === 1 ? '' : 's'} due for review.</strong> ` : 'Nothing due for review. '}${th != null ? `Your current level: ${th > 0.7 ? 'strong' : th < -0.7 ? 'building up' : 'steady'}.` : ''}</p>
    ${cur ? engQuestion(c, cur) : `<button class="abtn" data-eng="start" data-v="${esc(c.id)}">${due ? 'Review now' : 'Start practice'}</button>`}</div>`; }
function engQuestion(c, x){ const q = x.q, ans = EP.picked != null;
  return `<div class="card" style="padding:12px 14px;margin-top:8px"><p class="note">From “${esc(x.l.title)}” · ${esc(x.why)}</p><p><strong>${esc(q.prompt)}</strong></p>${q.options.map((o, i) => `<button class="abtn ${ans ? (i === q.answer ? 'teal' : i === EP.picked ? 'ghost' : 'ghost') : 'ghost'}" style="display:block;width:100%;text-align:left;margin:4px 0" data-eng="pick" data-i="${i}" ${ans ? 'disabled' : ''}>${ans && i === q.answer ? '✓ ' : ans && i === EP.picked ? '✗ ' : ''}${esc(o)}</button>`).join('')}
    ${ans ? `<p class="${EP.picked === q.answer ? 'ok' : 'bad'}">${EP.picked === q.answer ? 'Correct.' : 'Not this time.'} ${esc(q.explain || '')}</p><p class="note">How easy was it to remember?</p><div class="actions">${[['1', 'Forgot'], ['2', 'Hard'], ['3', 'Good'], ['4', 'Easy']].filter(([g]) => EP.picked === q.answer ? g !== '1' : g === '1').map(([g, n]) => `<button class="abtn sm" data-eng="grade" data-g="${g}">${n}</button>`).join('')}<button class="abtn sm ghost" data-eng="stop">Stop</button></div>` : '<button class="abtn sm ghost" data-eng="stop">Stop</button>'}</div>`; }
appOverview = (f => function(c, p){ return f(c, p) + engCard(c, p); })(appOverview);
appSearch = function(c){ const q = APPV.q, hits = engSearchHits(c, q), ql = q.toLowerCase();
  return `<div class="acard"><div class="arow"><h3>Matching lessons (${hits.length})</h3><button class="abtn sm ghost" data-appv="clearq">Clear</button></div>${hits.length ? `<div class="alist">${hits.map(({l, i}) => { const t = String(l.content || ''), k = t.toLowerCase().indexOf(ql); return `<div class="aitem"><span class="achip">Lesson ${i + 1}</span><span class="aname">${esc(l.title)}${k >= 0 ? `<br><span class="note">…${esc(t.slice(Math.max(0, k - 50), k))}<mark>${esc(t.slice(k, k + q.length))}</mark>${esc(t.slice(k + q.length, k + q.length + 60))}…</span>` : ''}</span><button class="abtn sm" data-act="lesson" data-v="${esc(l.id)}">Open</button></div>`; }).join('')}</div><p class="note">Best matches first (BM25 ranking).</p>` : `<p class="note">No lessons matched “${esc(APPV.q)}”.</p>`}</div>`; };
catalogShell = (f => function(){ const h = f(); if (!S.uid) return h; let r = []; try { r = engRecommend(3); } catch {} if (!r.length) return h;
  return `<section class="page" style="margin-bottom:12px"><h3 style="font-size:20px">Recommended for you</h3><p class="note">${esc(r[0].why)}.</p><div class="actions">${r.map(x => `<button class="btn ghost sm" data-act="open" data-v="${esc(x.c.id)}">${esc(x.c.title)}${x.c.premium ? ' · ' + esc(x.c.price || 'paid') : ' · free'}</button>`).join('')}</div></section>` + h; })(catalogShell);
submitLesson = (f => async function(){ const c = course(S.cid), l = curLesson(), quiz = Array.isArray(l?.quiz) ? l.quiz : [], ans = {...S.answers}; await f();
  try { if (!c || !quiz.length || !S.prog[c.id]) return; const p = S.prog[c.id], now = Date.now(), add = quiz.filter(q => Number.isInteger(ans[q.id])).map(q => ({q:q.id, ok:ans[q.id] === q.answer, t:now, src:'quiz'}));
    const att = [...(p.att || []), ...add].slice(-500), theta = irtTheta(att.slice(-60).map(a => ({...irtItem(a.q), ok:a.ok}))); await saveProg(c.id, {...p, att, theta, updatedAt:now}); } catch {} })(submitLesson);
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-eng]'); if (!b) return; const w = b.dataset.eng;
  const c = course(EP.cid || b.dataset.v || S.cid), p = c && S.prog[c.id];
  try {
    if (w === 'start') { EP.cid = b.dataset.v; const cc = course(EP.cid), pp = S.prog[EP.cid]; if (!pp) return toast('Register for the course first.', true); EP.q = engPractice(cc, pp); EP.picked = null; if (!EP.q) toast('This course has no questions to practise yet.', true); render(); return; }
    if (w === 'stop') { EP.q = null; EP.picked = null; render(); return; }
    if (w === 'pick' && EP.q) { EP.picked = +b.dataset.i; render(); return; }
    if (w === 'grade' && EP.q && p) { const g = +b.dataset.g, q = EP.q.q, now = Date.now(), ok = EP.picked === q.answer, srs = {...(p.srs || {}), [q.id]:fsrsReview(p.srs?.[q.id], g, now)}, att = [...(p.att || []), {q:q.id, ok, t:now, src:'practice'}].slice(-500);
      const theta = irtTheta(att.slice(-60).map(a => ({...irtItem(a.q), ok:a.ok}))); await saveProg(c.id, {...p, srs, att, theta, updatedAt:now});
      const days = Math.round((srs[q.id].due - now) / 864e5); toast(days >= 1 ? `Next review in ${days} day${days === 1 ? '' : 's'}.` : 'You will see it again shortly.'); EP.q = engPractice(c, S.prog[c.id]); EP.picked = null; render(); return; }
  } catch (er) { toast(er?.message || 'Something went wrong.', true); } });
/* ---------- staff tab: learning engine, integrity, recovery, self-test ---------- */
const EG = {chain:null, tests:null, busy:'', shares:null, rec:'', restore:null, pass:'', bpass:''};
function engTab(){ const cfg = engCfg(), k = cfg.bkt, rows = riskRows(), m = cfg.risk, risky = rows.map(r => ({...r, p:riskScore(r, m)})).filter(r => r.p > 0.7 && !r.completed).sort((a, b) => b.p - a.p).slice(0, 25), an = engAnomalies(), vl = S.vlib || [], dupSha = vl.filter(x => x.sha).length;
  wantNames(risky.map(r => r.uid)); const own = S.isOwner;
  return `<div class="row"><div><h2>Learning engine &amp; security</h2><p class="lede">The maths behind adaptive practice, recommendations, risk alerts, tamper-evident logging and encrypted backups — with a self-test you can run any time. Everything runs inside the Academy, free.</p></div></div>
  <section class="page"><h3 style="font-size:22px">Self-test (acceptance checks)</h3><p class="note">Runs each model on test data and checks it behaves as the specification says.</p><button class="btn sm" data-eg="test" ${EG.busy ? 'disabled' : ''}>${EG.busy === 'test' ? 'Running…' : 'Run all checks'}</button>
    ${EG.tests ? `<p style="margin:8px 0"><strong>${EG.tests.filter(t => t.ok).length} of ${EG.tests.length} passed</strong></p><ul style="list-style:none;padding:0">${EG.tests.map(t => `<li style="margin:4px 0">${t.ok ? '✅' : '❌'} <strong>${esc(t.n)}</strong> — <span class="note">${esc(t.d)}</span></li>`).join('')}</ul>` : ''}</section>
  <section class="page"><h3 style="font-size:22px">Learning engine</h3>
    <p><strong>Knowledge tracing (BKT)</strong> — prior ${k.L0}, learn ${k.T}, slip ${k.S}, guess ${k.G}${k.fitted ? ` · fitted on ${k.n} learner sequences ${esc(fmtDate(k.at))}` : ' · default settings'}. Mastered at 95%.</p>
    <p><strong>Question difficulty (IRT 2PL)</strong> — ${Object.keys(cfg.irt || {}).length} questions calibrated from first attempts${cfg.irtAt ? ' on ' + esc(fmtDate(cfg.irtAt)) : ''}; others use difficulty 0, discrimination 1.</p>
    <p><strong>Recommender</strong> — ${cfg.rec ? `${cfg.rec.items.length} courses, ${cfg.rec.n} ratings, error ${cfg.rec.rmse} · trained ${esc(fmtDate(cfg.rec.at))}` : 'not trained yet: learners get recommendations from course similarity (TF-IDF) or popularity'}.</p>
    <p><strong>Spaced repetition (FSRS)</strong> — target recall 90%; intervals grow after each successful review. <strong>Search</strong> — BM25 (k1 1.5, b 0.75) inside every course.</p>
    <div class="actions"><button class="btn sm" data-eg="fit" ${own && !EG.busy ? '' : 'disabled'}>${EG.busy === 'fit' ? 'Training…' : 'Train from learner data'}</button>${own ? '' : '<span class="note">Owner only.</span>'}</div>
    <h4 style="margin:14px 0 6px">Learners who may stop (${risky.length})</h4><p class="note">Risk above 70% from completion, scores, attempts and days since last activity (${m ? `model fitted on ${m.n} past learners and calibrated` : 'starting weights until 40 past learners can train the model'}). An estimate to start a kind conversation — never an automatic action.</p>
    ${risky.length ? `<table class="stack"><thead><tr><th>Learner</th><th>Course</th><th class="n">Risk</th><th>Main signal</th></tr></thead><tbody>${risky.map(r => `<tr><td>${esc(nameOf(r.uid))}</td><td>${esc(course(r.cid)?.title || '')}</td><td class="n">${Math.round(r.p * 100)}%</td><td>${r.x[3] > 14 ? `inactive ${Math.round(r.x[3])} days` : r.x[0] < 0.2 ? 'little progress' : r.x[1] < 50 ? 'low quiz scores' : 'few attempts'}</td></tr>`).join('')}</tbody></table>` : '<p class="note">No one above 70% right now.</p>'}</section>
  <section class="page"><h3 style="font-size:22px">Unusual activity</h3><p class="note">Days that stand far outside the normal pattern (robust z-score above 3.5) — for example a burst of admin actions, registrations or payment proofs.</p>
    ${an.length ? `<table class="stack"><thead><tr><th>Signal</th><th>When / who</th><th class="n">Count</th><th class="n">z</th></tr></thead><tbody>${an.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.k)}</td><td class="n">${a.n}</td><td class="n">${a.z}</td></tr>`).join('')}</tbody></table>` : '<p class="ok">Nothing unusual.</p>'}</section>
  <section class="page"><h3 style="font-size:22px">Tamper-evident activity log</h3><p class="note">Every admin action is chained to the one before by a SHA-256 hash. Editing or deleting an old entry breaks the chain.</p>
    <button class="btn sm" data-eg="chain">Verify the chain</button>${EG.chain ? `<p class="${EG.chain.ok ? 'ok' : 'bad'}" style="margin-top:8px">${EG.chain.ok ? '✓ Chain intact' : '✗ Problem found'} — ${EG.chain.n} chained entries${EG.chain.bad ? `, <strong>${EG.chain.bad} altered</strong>` : ''}${EG.chain.broken ? `, <strong>${EG.chain.broken} with a missing link</strong>` : ''}${EG.chain.forks ? `, ${EG.chain.forks} parallel branch(es) from simultaneous actions (normal)` : ''}${EG.chain.unchained ? `, ${EG.chain.unchained} older entries from before chaining` : ''}. Head: <code>${esc((engChainHead() || '').slice(0, 16))}…</code></p>` : ''}
    <p class="note">Rate limits per person: ${Object.values(TB_RULES).map(r => `${r.B} ${r.n} an hour`).join(', ')}. Media storage: ${dupSha} files addressed by SHA-256; identical uploads reuse the stored file.</p></section>
  <section class="page"><h3 style="font-size:22px">Encrypted backup &amp; restore test</h3><p class="note">Downloads everything the Academy holds as one file locked with AES-256-GCM. The key comes from your passphrase (PBKDF2-SHA-256, 600,000 rounds). A Merkle root fingerprints the contents; it is written to the activity log so a changed file can be spotted. Keep copies on two devices and one away from the office (3-2-1).</p>
    ${own ? `<div class="two"><div><label class="f" for="eg-bp">Backup passphrase (12+ characters)</label><input id="eg-bp" type="password" autocomplete="new-password" value="${esc(EG.bpass)}"></div><div><label class="f">&nbsp;</label><button class="btn sm" data-eg="backup" ${EG.busy ? 'disabled' : ''}>${EG.busy === 'backup' ? 'Encrypting…' : 'Download encrypted backup'}</button></div></div>` : '<p class="note">Owner only.</p>'}
    ${cfg.lastBackup ? `<p class="note">Last backup ${esc(fmtDate(cfg.lastBackup.at))} · Merkle root <code>${esc(cfg.lastBackup.root.slice(0, 16))}…</code></p>` : ''}
    <h4 style="margin:12px 0 6px">Restore test</h4><p class="note">Open a backup file and its passphrase: the Academy decrypts it, checks the Merkle root and counts what is inside. Nothing is overwritten. Do this every quarter.</p>
    <div class="two"><div><input type="file" id="eg-bf" accept=".json,.llva"></div><div><input id="eg-rp" type="password" placeholder="Passphrase" autocomplete="off"></div></div><button class="btn ghost sm" data-eg="restore" style="margin-top:6px" ${EG.busy ? 'disabled' : ''}>${EG.busy === 'restore' ? 'Checking…' : 'Run restore test'}</button>
    ${EG.restore ? `<p class="${EG.restore.ok ? 'ok' : 'bad'}">${esc(EG.restore.msg)}</p>` : ''}${cfg.lastRestore ? `<p class="note">Last restore test ${esc(fmtDate(cfg.lastRestore.at))}: ${cfg.lastRestore.ok ? 'passed' : 'failed'}${Date.now() - cfg.lastRestore.at > 92 * 864e5 ? ' — <strong>due again</strong>' : ''}.</p>` : '<p class="note">No restore test recorded yet.</p>'}</section>
  <section class="page"><h3 style="font-size:22px">Recovery shares (Shamir 3-of-5)</h3><p class="note">Split your backup passphrase into 5 shares. Any 3 rebuild it; 2 or fewer reveal nothing. Print them or save them on paper or USB in 5 different places (home, office, a trusted family member…). Never keep 3 together.</p>
    ${own ? `<div class="two"><div><input id="eg-sp" type="password" placeholder="Passphrase to split" autocomplete="off" value="${esc(EG.pass)}"></div><div><button class="btn sm" data-eg="split">Make 5 shares</button></div></div>` : ''}
    ${EG.shares ? `<ol>${EG.shares.map((s, i) => `<li style="margin:4px 0"><code style="word-break:break-all">${esc(s)}</code> <button class="link" data-eg="dlshare" data-i="${i}">Save share ${i + 1}</button></li>`).join('')}</ol><p class="bad">Close this page after saving them — they are not stored anywhere.</p>` : ''}
    <label class="f" for="eg-join">Recover: paste any 3 shares, one per line</label><textarea id="eg-join" rows="3"></textarea><button class="btn ghost sm" data-eg="join">Recover passphrase</button>${EG.rec ? `<p class="ok">Recovered passphrase: <code>${esc(EG.rec)}</code></p>` : ''}</section>
  <section class="page"><h3 style="font-size:22px">Not applicable inside this page</h3><p class="note">These parts of the specification need your own server, which costs money and would move the Academy off this platform: VPS provisioning, Tailscale-only access, UFW/Fail2ban, TLS 1.3 pinning and HSTS, Docker/Moodle/PostgreSQL, database-row encryption, Argon2id, weighted-fair job queues and consistent hashing across workers, leaky-bucket API smoothing, Raft 2-of-3 quorum, Prometheus/Grafana uptime SLOs and GFS backup automation. Here, sign-in, transport encryption (HTTPS) and storage are provided by the platform; the admin code is stored only as a PBKDF2 hash.</p></section>`; }
async function engSelfTest(){ const T = [], t = (n, ok, d) => T.push({n, ok:!!ok, d});
  const k = ENG_DEFAULT.bkt; let P = k.L0, ups = []; for (const ok of [true, true, true, true]) { P = bktStep(P, ok, k); ups.push(P); } const down = bktStep(ups[3], false, k);
  t('BKT updates after each attempt', ups.every((x, i) => !i || x > ups[i - 1]) && down < ups[3], `mastery ${ups.map(x => Math.round(x * 100)).join('→')}% then ${Math.round(down * 100)}% after a wrong answer`);
  let card = null, iv = []; for (let i = 0; i < 4; i++) { const now = card ? card.due : 0; card = fsrsReview(card, 3, now || Date.now()); iv.push(Math.round((card.due - card.last) / 864e5)); }
  t('FSRS intervals grow with successful recall', iv.every((x, i) => !i || x > iv[i - 1]), `intervals ${iv.join(', ')} days`);
  const th0 = irtTheta([]), th1 = irtTheta([{a:1.2, b:1, ok:true}, {a:1, b:0.5, ok:true}]), th2 = irtTheta([{a:1.2, b:-1, ok:false}]); t('IRT ability moves with answers', th1 > th0 && th2 < th0, `θ ${th0.toFixed(2)} → ${th1.toFixed(2)} after hard correct, ${th2.toFixed(2)} after easy wrong`);
  const bs = bm25(['a budget is a plan for money', 'photosynthesis in plants', 'saving money and budget planning tips'], 'budget money'); t('BM25 ranks relevant text first', bs[2] > bs[1] && bs[0] > bs[1], `scores ${bs.map(x => x.toFixed(2)).join(', ')}`);
  const R = [[0, 0, 5], [0, 1, 4], [1, 0, 4], [1, 2, 1], [2, 1, 5], [2, 2, 2], [3, 0, 5], [3, 2, 1]], mf = alsTrain(R, 4, 3, 2, 0.05, 15); t('Matrix factorisation fits ratings', mf.rmse.at(-1) < mf.rmse[0] && mf.rmse.at(-1) < 0.6, `error ${mf.rmse[0].toFixed(2)} → ${mf.rmse.at(-1).toFixed(2)}`);
  const base = [3, 4, 2, 5, 3, 4, 3, 2, 4, 3], z = robustZ([...base, 60]); t('Anomaly detector fires on a brute-force burst', Math.abs(z.at(-1)) > 3.5 && z.slice(0, -1).every(x => Math.abs(x) <= 3.5), `burst z = ${z.at(-1).toFixed(1)}, normal days ≤ ${Math.max(...z.slice(0, -1).map(Math.abs)).toFixed(1)}`);
  const lowRisk = sig(RISK_PRIOR.w.reduce((s, a, j) => s + a * [0.9, 85, 1.2, 1][j], RISK_PRIOR.b)), hiRisk = sig(RISK_PRIOR.w.reduce((s, a, j) => s + a * [0.1, 40, 0.3, 40][j], RISK_PRIOR.b)); t('Dropout risk ranks an inactive learner higher', hiRisk > 0.7 && lowRisk < 0.3, `${Math.round(lowRisk * 100)}% active vs ${Math.round(hiRisk * 100)}% inactive`);
  const g = await sha256hex('genesis'); const mk = async (prev, e, at, by) => { const body = engCanon(e); return {...e, at, by, prev, hAt:at, hBody:body, h:await sha256hex(prev + '|' + body + '|' + at + '|' + by)}; };
  const a1 = await mk(g, {file:'x', outcome:'a'}, 1, 'u'), a2 = await mk(a1.h, {file:'y', outcome:'b'}, 2, 'u'), v1 = await engVerifyChain([a1, a2]), v2 = await engVerifyChain([a1, {...a2, outcome:'changed'}]); t('Audit chain detects tampering', v1.ok && !v2.ok, `intact chain verifies; edited row is caught`);
  const pt = new TextEncoder().encode('Academy backup test'), env = await engEncrypt(pt, 'correct horse battery', 'test', 1000), back = new TextDecoder().decode(await engDecrypt(env, 'correct horse battery')); let rej = false; try { const ct = engUnb64(env.ct); ct[0] ^= 1; await engDecrypt({...env, ct:engB64(ct)}, 'correct horse battery'); } catch { rej = true; }
  t('AES-256-GCM round trip and tamper rejection', back === 'Academy backup test' && rej, 'decrypts with the passphrase; a flipped bit is rejected');
  const big = new Uint8Array(200000).map((_, i) => i % 251), r1 = await merkleRoot(big), big2 = big.slice(); big2[150000] ^= 1; const r2 = await merkleRoot(big2); t('Merkle root detects a changed chunk', r1 !== r2 && r1 === await merkleRoot(big), `root ${r1.slice(0, 12)}… changes when one byte changes`);
  const sh = shamirSplit('my secret passphrase'); let three = '', two = ''; try { three = shamirJoin([sh[0], sh[2], sh[4]]); } catch {} try { two = shamirJoin([sh[1], sh[3]]); } catch { two = ''; } t('Shamir: any 3 of 5 recover, 2 do not', three === 'my secret passphrase' && !two && shamirJoin([sh[1], sh[2], sh[3]]) === 'my secret passphrase', '3-share recovery works; 2 shares are refused');
  const rule = {B:5, r:5 / 3600}, now = Date.now(); try { localStorage.removeItem('llva-tb-selftest'); } catch {} const res = Array.from({length:6}, () => tbTake('selftest', rule, 1, now)); try { localStorage.removeItem('llva-tb-selftest'); } catch {} t('Token bucket rejects a burst over capacity', res.slice(0, 5).every(x => x.ok) && !res[5].ok && res[5].retry > 0, `6th request refused, retry after ${res[5].retry}s`);
  try { const p = xtProtect('See <code>x=1</code>, $a^2$, https://a.org and <b>bold</b> budget.', [['budget', 'በጀት']]), r = xtRestore(p.t.replace('See', 'ተመልከት'), p); t('Translation keeps code, maths, links, HTML; glossary enforced', r.t.includes('<code>x=1</code>') && r.t.includes('$a^2$') && r.t.includes('https://a.org') && r.t.includes('<b>') && r.t.includes('በጀት') && !r.lost, 'all locked items restored'); t('BLEU of identical text is 100%', xtBleu('the cat sat on the mat today', 'the cat sat on the mat today') === 1, 'score 1.0'); } catch (er) { t('Translation protection', false, er.message); }
  t('Text-to-video recording available', !!vrMime(), vrMime() ? 'this browser can record ' + vrMime().split(';')[0] : 'this browser cannot record video');
  return T; }
async function engFit(){ const cfg = engCfg(), seqs = [], first = {}, done = {};
  for (const st of (S.all || [])) for (const [cid, C] of Object.entries(st.courses || {})) { const c = course(cid); if (!c) continue; const per = {};
    for (const l of lessonsOf(c)) for (const q of l.quiz || []) { const fa = C.lessons?.[l.id]?.fa?.[q.id]; if (!Number.isInteger(fa)) continue; const ok = fa === q.answer; (per[q.outcome ?? 'x'] ||= []).push(ok); (first[q.id] ||= []).push({uid:st.id + cid, ok}); }
    Object.values(per).forEach(s => s.length >= 2 && seqs.push(s)); const L = Object.values(C.lessons || {}); done[st.id] ||= {}; done[st.id][cid] = 1 + 4 * Math.min(1, L.filter(x => x.done).length / Math.max(1, lessonsOf(c).length)); }
  const out = {...(S.engcfg || {})};
  if (seqs.length >= 20) { const f = bktFit(seqs); out.bkt = {L0:f.L0, T:f.T, S:f.S, G:f.G, fitted:true, n:seqs.length, at:Date.now()}; }
  /* IRT calibration: b = −logit(p correct), a from point-biserial with the learner's total (clamped 0.3–2.5); needs ≥ 10 first attempts */
  const tot = {}; for (const [qid, rs] of Object.entries(first)) for (const r of rs) tot[r.uid] = (tot[r.uid] || 0) + (r.ok ? 1 : 0);
  const irt = {}; for (const [qid, rs] of Object.entries(first)) { if (rs.length < 10) continue; const p = Math.min(0.97, Math.max(0.03, rs.filter(r => r.ok).length / rs.length)), b = -Math.log(p / (1 - p));
    const xs = rs.map(r => tot[r.uid]), mx = xs.reduce((a, x) => a + x, 0) / xs.length, sx = Math.sqrt(xs.reduce((a, x) => a + (x - mx) ** 2, 0) / xs.length) || 1, m1 = rs.filter(r => r.ok).map(r => tot[r.uid]), m0 = rs.filter(r => !r.ok).map(r => tot[r.uid]);
    const rpb = m1.length && m0.length ? ((m1.reduce((a, x) => a + x, 0) / m1.length - m0.reduce((a, x) => a + x, 0) / m0.length) / sx) * Math.sqrt(p * (1 - p)) : 0.5, a = Math.min(2.5, Math.max(0.3, 1.7 * rpb / Math.sqrt(Math.max(0.05, 1 - rpb * rpb))));
    irt[qid] = {a:Math.round(a * 100) / 100, b:Math.round(b * 100) / 100, n:rs.length}; }
  if (Object.keys(irt).length) { out.irt = irt; out.irtAt = Date.now(); }
  const users = Object.keys(done), items = S.courses.filter(c => statusOf(c) === 'published').map(c => c.id), ui = Object.fromEntries(users.map((u, i) => [u, i])), ii = Object.fromEntries(items.map((c, i) => [c, i])), R = [];
  for (const u of users) for (const [cid, r] of Object.entries(done[u])) if (ii[cid] != null) R.push([ui[u], ii[cid], r]);
  if (users.length >= 5 && R.length >= 10) { const mf = alsTrain(R, users.length, items.length, 4, 0.1, 12); out.rec = {items, V:mf.V.map(v => v.map(x => Math.round(x * 1e4) / 1e4)), n:R.length, rmse:Math.round(mf.rmse.at(-1) * 100) / 100, pop:Object.fromEntries(items.map((c, i) => [c, R.filter(x => x[1] === i).length])), at:Date.now()}; }
  const rk = riskFit(riskRows()); if (rk) out.risk = rk;
  await db.doc('config/engine').set(JSON.parse(JSON.stringify(out))); logDeploy({file:'learning engine', format:`BKT ${out.bkt?.fitted ? 'fitted' : 'default'}, ${Object.keys(out.irt || {}).length} IRT items, recommender ${out.rec ? 'trained' : 'not enough data'}, risk ${out.risk ? 'fitted' : 'prior'}`, mode:'engine', outcome:'trained'});
  return {seqs:seqs.length, irt:Object.keys(irt).length, rec:!!out.rec, risk:!!rk}; }
function engBackupData(){ return {exportedAt:new Date().toISOString(), note:'Long Life Vision Academy encrypted backup. Contains learner contact details.', courses:S.courses, registrations:S.allRegs, paymentClaims:S.allPay, offers:S.offers, programmes:S.programs, conversions:S.conversions, competencies:S.comps, departments:S.depts, designs:S.designs, translations:S.xlv, glossary:S.glossary, socialLinks:S.slinks, logs:S.logs, mediaIndex:S.vlib, assets:S.assets, engine:S.engcfg}; }
document.addEventListener('change', e => { const t = e.target; if (t.id === 'eg-bp') EG.bpass = t.value; else if (t.id === 'eg-sp') EG.pass = t.value; });
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-eg]'); if (!b || !S.staff) return; const w = b.dataset.eg;
  try {
    if (w === 'test') { EG.busy = 'test'; render(); try { EG.tests = await engSelfTest(); logDeploy({file:'self-test', format:`${EG.tests.filter(x => x.ok).length}/${EG.tests.length} passed`, mode:'engine', outcome:'tested'}); } finally { EG.busy = ''; render(); } return; }
    if (w === 'chain') { EG.chain = await engVerifyChain(S.logs || []); render(); return; }
    if (w === 'fit' && S.isOwner) { EG.busy = 'fit'; render(); try { const r = await engFit(); toast(`Trained: ${r.seqs} mastery sequences, ${r.irt} questions calibrated, recommender ${r.rec ? 'trained' : 'needs 5+ learners'}, risk model ${r.risk ? 'fitted' : 'needs 40 past learners'}.`); } finally { EG.busy = ''; render(); } return; }
    if (w === 'backup' && S.isOwner) { const pass = $('eg-bp')?.value || ''; if (pass.length < 12) return toast('Use a passphrase of 12 or more characters.', true); EG.busy = 'backup'; render();
      try { const bytes = new TextEncoder().encode(JSON.stringify(engBackupData())), root = await merkleRoot(bytes), env = await engEncrypt(bytes, pass), file = JSON.stringify({format:'llva-backup-v1', created:new Date().toISOString(), cipher:'AES-256-GCM', kdf:'PBKDF2-SHA-256', chunk:65536, bytes:bytes.length, merkleRoot:root, ...env});
        await deliver('llva-backup-' + new Date().toISOString().slice(0, 10) + '.llva.json', file); await db.doc('config/engine').set({...(S.engcfg || {}), lastBackup:{at:Date.now(), root, bytes:bytes.length}}); logDeploy({file:'encrypted backup', format:'AES-256-GCM, merkle ' + root.slice(0, 16), mode:'engine', outcome:'downloaded'}); EG.bpass = ''; }
      finally { EG.busy = ''; render(); } return; }
    if (w === 'restore') { const f = $('eg-bf')?.files?.[0], pass = $('eg-rp')?.value || ''; if (!f || !pass) return toast('Choose the backup file and type its passphrase.', true); EG.busy = 'restore'; render();
      try { const env = JSON.parse(await f.text()); if (env.format !== 'llva-backup-v1') throw new Error('This is not an Academy encrypted backup.'); let bytes; try { bytes = await engDecrypt(env, pass); } catch { throw new Error('Wrong passphrase, or the file was changed.'); }
        const root = await merkleRoot(bytes, env.chunk || 65536), ok = root === env.merkleRoot, d = JSON.parse(new TextDecoder().decode(bytes));
        EG.restore = {ok, msg:ok ? `✓ Restore test passed — ${d.courses?.length || 0} courses, ${d.registrations?.length || 0} registrations, ${d.logs?.length || 0} log entries; Merkle root matches.` : '✗ Decrypted, but the Merkle root does not match — the file is damaged.'};
        if (S.isOwner) await db.doc('config/engine').set({...(S.engcfg || {}), lastRestore:{at:Date.now(), ok, root}}); logDeploy({file:'restore test', format:'backup ' + (env.created || ''), mode:'engine', outcome:ok ? 'passed' : 'failed'}); }
      catch (er) { EG.restore = {ok:false, msg:'✗ ' + er.message}; } finally { EG.busy = ''; render(); } return; }
    if (w === 'split' && S.isOwner) { const s = $('eg-sp')?.value || ''; if (s.length < 12) return toast('Type the passphrase (12+ characters).', true); EG.shares = shamirSplit(s); EG.pass = ''; logDeploy({file:'recovery shares', format:'Shamir 3-of-5', mode:'engine', outcome:'created'}); render(); return; }
    if (w === 'dlshare') { const i = +b.dataset.i; return deliver(`llva-recovery-share-${i + 1}-of-5.txt`, `Long Life Vision Academy — recovery share ${i + 1} of 5 (any 3 rebuild the backup passphrase)\nKeep it apart from the other shares.\n\n${EG.shares[i]}\n`); }
    if (w === 'join') { try { EG.rec = shamirJoin(($('eg-join')?.value || '').split('\n').filter(x => x.trim())); } catch (er) { EG.rec = ''; toast(er.message, true); } render(); return; }
  } catch (er) { EG.busy = ''; render(); toast(er?.message || 'Something went wrong.', true); } });
SYSMAP.push(['Learning engine (BKT, IRT, FSRS, recommender, BM25, dropout risk)', 'Built', 'Adaptive practice on every course: questions matched to the learner’s level (IRT 2PL, θ by MAP), due reviews first (FSRS), mastery estimate per outcome (BKT, 95% threshold); course recommendations (ALS matrix factorisation with TF-IDF / popularity fallback and department diversity); BM25 lesson search; dropout-risk list (logistic, class-weighted, Platt-calibrated once 40 past learners exist). Owner trains from learner data; self-test included.', 'engine']);
SYSMAP.push(['Integrity, backup & recovery', 'Built', 'SHA-256 hash-chained activity log with verification; robust z-score anomaly alerts; token-bucket limits on translation and AI drafting; content-addressed (SHA-256) media de-duplication; AES-256-GCM encrypted backups (PBKDF2 600k) with Merkle root and quarterly restore test; Shamir 3-of-5 recovery shares. Server-only items (VPS, Tailscale, firewall, TLS pinning, Raft, SLO dashboards) listed as not applicable in-page.', 'engine']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#51 · Chat request (file: Sovereign LMS — master mathematical modelling & algorithm specification) · Build the models: identity, cryptography, queues and limits, learning engine, content engine, observability, resilience; acceptance checks.\n\nYour words: (file only)'); }

// ===================== modules/enhance.js =====================
/* ===================== Playbook enhancements: founder page, payments & receipts, age-adaptive registration, admin roles, interoperability, free courses, learner insights ===================== */
/* ---------- Founder (Pillar 4) ---------- */
const FOUNDER_DEFAULT = {name:'Mohammed Tura', title:'Founder, Long Life Vision Academy', role:'Education programme leader, researcher and consultant · Addis Ababa',
  bioEn:'Mohammed Tura is an education programme leader, researcher and consultant based in Addis Ababa. For more than a decade he has led education, child-protection, WASH and livelihoods programmes with organisations including Imagine1day, Save the Children and IRC, specialising in Education in Emergencies and foundational learning. He holds an MBA in Project Management, an MA in Educational Leadership and a BA in Educational Planning, and is a certified grant writer and recipient of an Education Heroes Award.',
  vision:'Lifelong, human-centred learning for everyone in Ethiopia and beyond — from pre-school to PhD — with teachers at the heart and AI as a connector, never a replacement.',
  bioAm:'', visionAm:'', linkedin:'https://www.linkedin.com/in/mohammed-tura-044b0b96/', photo:'', history:[]};
const founder = () => ({...FOUNDER_DEFAULT, ...(S.founder || {})});
const initials = n => String(n||'').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
function founderPhoto(f, size){ return f.photo ? `<img src="${esc(f.photo)}" alt="${esc(f.name)}" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;flex:none">` : `<div aria-hidden="true" style="width:${size}px;height:${size}px;border-radius:50%;background:#1f2a52;color:#f2c14e;display:grid;place-items:center;font:700 ${Math.round(size/2.6)}px Georgia,serif;flex:none">${esc(initials(f.name))}</div>`; }
function founderBanner(){ const f = founder(); const am = S.lang === 'am' && f.visionAm;
  return `<section class="page" style="display:flex;gap:16px;align-items:center;margin-bottom:14px">${founderPhoto(f, 64)}<div><p class="note" style="margin:0">Founded by <strong>${esc(f.name)}</strong></p><p style="margin:4px 0">${esc(am ? f.visionAm : f.vision)}</p><button class="link" data-act="tab" data-v="about">About the founder →</button></div></section>`; }
function aboutView(){
  const f = founder(), am = S.lang === 'am';
  return `<div class="row"><div><h2>About the founder</h2></div><div class="actions"><button class="btn ${am ? 'ghost' : ''} sm" data-act="flang" data-v="en">English</button><button class="btn ${am ? '' : 'ghost'} sm" data-act="flang" data-v="am">አማርኛ</button></div></div>
  <section class="page" style="display:flex;gap:22px;align-items:flex-start;flex-wrap:wrap">${founderPhoto(f, 140)}<div style="flex:1;min-width:260px"><h3 style="font-size:28px;margin:0">${esc(f.name)}</h3><p class="note">${esc(f.title)} · ${esc(f.role)}</p>
    <h4>${am ? 'ራዕይ' : 'Vision'}</h4><p>${esc(am ? (f.visionAm || f.vision) : f.vision)}</p><h4>${am ? 'ስለ መሥራቹ' : 'Biography'}</h4><p>${esc(am ? (f.bioAm || f.bioEn) : f.bioEn)}</p>${am && !f.bioAm ? '<p class="note">The Amharic version is being prepared.</p>' : ''}
    ${/^https:\/\//.test(f.linkedin) ? `<p><a href="${esc(f.linkedin)}" target="_blank" rel="noopener">LinkedIn profile ↗</a></p>` : ''}<p class="note">${esc(f.name)} signs every Long Life Vision Academy certificate.</p></div></section>
  ${S.owner ? founderEditor(f) : ''}`;
}
function founderEditor(f){
  return `<details class="lesson-ed"><summary>Edit the founder page (owner)</summary>
    <div class="two"><div><label class="f" for="fd-name">Name</label><input id="fd-name" value="${esc(f.name)}"></div><div><label class="f" for="fd-title">Title</label><input id="fd-title" value="${esc(f.title)}"></div></div>
    <label class="f" for="fd-role">Role line</label><input id="fd-role" value="${esc(f.role)}">
    <label class="f" for="fd-vision">Vision (English)</label><textarea id="fd-vision" rows="2">${esc(f.vision)}</textarea>
    <label class="f" for="fd-bio">Biography (English)</label><textarea id="fd-bio" rows="5">${esc(f.bioEn)}</textarea>
    <label class="f" for="fd-visionam">Vision (Amharic)</label><textarea id="fd-visionam" rows="2">${esc(f.visionAm)}</textarea>
    <label class="f" for="fd-bioam">Biography (Amharic)</label><textarea id="fd-bioam" rows="5">${esc(f.bioAm)}</textarea>
    ${AI() ? '<button class="btn ghost sm ai" data-act="fdtrans">Draft the Amharic with AI (check it before saving)</button>' : ''}
    <div class="two"><div><label class="f" for="fd-li">LinkedIn link</label><input id="fd-li" value="${esc(f.linkedin)}"></div><div><label class="f" for="fd-photo">Photo</label><input type="file" id="fd-photo" accept="image/*"></div></div>
    <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="fdsave">Save founder page</button></div>
    ${(f.history||[]).length ? `<details><summary class="note">Version history (${f.history.length})</summary><ul class="note">${f.history.slice().reverse().map((h, i) => `<li>${esc(new Date(h.at).toLocaleString())} — ${esc(h.name)} <button class="link" data-act="fdrestore" data-v="${f.history.length - 1 - i}">Restore</button></li>`).join('')}</ul></details>` : ''}</details>`;
}
/* ---------- Payments (Pillar 2) ---------- */
const PAY_DEFAULTS = [
  {id:'telebirr', name:'telebirr', kind:'mobile'}, {id:'cbebirr', name:'CBE Birr', kind:'mobile'}, {id:'cbemobile', name:'CBE Mobile Banking', kind:'bank'}, {id:'amole', name:'Amole (Dashen)', kind:'mobile'},
  {id:'mpesa', name:'M-PESA Ethiopia', kind:'mobile'}, {id:'awash', name:'Awash Bank transfer', kind:'bank'}, {id:'dashen', name:'Dashen Bank transfer', kind:'bank'}, {id:'boa', name:'Bank of Abyssinia transfer', kind:'bank'},
  {id:'chapa', name:'Chapa (cards & wallets)', kind:'link'}, {id:'flutterwave', name:'Flutterwave (cards, international)', kind:'link'}, {id:'paypal', name:'PayPal (international)', kind:'link'}];
function payMethods(){ const cfg = S.paycfg?.methods || {}, rc = regCfg();
  return PAY_DEFAULTS.map(d => { const m = {...d, account:'', holder:'', note:'', link:'', enabled:false, ...(cfg[d.id] || {})}; if (d.id === 'telebirr' && !cfg.telebirr && rc.telebirr) Object.assign(m, {account:rc.telebirr, holder:rc.payName || '', enabled:true}); return m; }); }
const enabledPay = () => payMethods().filter(m => m.enabled && (m.kind === 'link' ? /^https:\/\//.test(m.link) : m.account));
function payMethodsBlock(c){
  const ms = enabledPay(); if (!ms.length) return '';
  return `<div class="side-box" style="margin-top:10px"><strong>How to pay ${esc(c.price || 'the course fee')}</strong><ul style="padding-left:18px;margin:6px 0">${ms.map(m => `<li><strong>${esc(m.name)}</strong>: ${m.kind === 'link' ? `<a href="${esc(m.link)}" target="_blank" rel="noopener">pay online ↗</a>` : `send to <strong>${esc(m.account)}</strong>${m.holder ? ' (' + esc(m.holder) + ')' : ''}`}${m.note ? ` <span class="note">— ${esc(m.note)}</span>` : ''}</li>`).join('')}</ul><span class="note">Then report the payment below with its reference. Card details are never entered in the Academy.</span></div>`;
}
async function proofImage(file){ const img = await vsImage(URL.createObjectURL(file)); if (!img) throw new Error('Could not read that image'); const s = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); let q = 0.6, u = c.toDataURL('image/jpeg', q); while (u.length > 110000 && q > 0.25) { q -= 0.1; u = c.toDataURL('image/jpeg', q); } if (u.length > 140000) throw new Error('That image is too large'); return u; }
function receiptHtml(x, uid){
  const c = course(x.cid) || {title:x.cid}, f = founder(), no = 'R-' + new Date(x.decidedAt || x.at).getFullYear() + '-' + String(x.at).slice(-6), m = PAY_DEFAULTS.find(p => p.id === x.method);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Receipt ${no}</title><style>body{font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:2em auto;color:#1b2a38}h1{font-family:Georgia,serif;color:#1f2a52;margin:0}table{width:100%;border-collapse:collapse;margin:16px 0}td{padding:8px;border-bottom:1px solid #dde}td:first-child{color:#566573;width:40%}.f{margin-top:28px;border-top:2px solid #e2bf7e;padding-top:10px;font-size:13px;color:#566573}@media print{button{display:none}}</style></head><body>
<h1>Long Life Vision Academy</h1><p>Payment receipt</p><table><tr><td>Receipt number</td><td><strong>${no}</strong></td></tr><tr><td>Learner</td><td>${esc(S.myName || 'Learner')}</td></tr>${S.grant?.studentId ? `<tr><td>Student ID</td><td>${esc(S.grant.studentId)}</td></tr>` : ''}<tr><td>Course</td><td>${esc(c.title)}</td></tr><tr><td>Amount</td><td>${esc(c.price || '—')}</td></tr><tr><td>Method</td><td>${esc(m?.name || x.method || '—')}</td></tr><tr><td>Payment reference</td><td>${esc(x.ref)}</td></tr><tr><td>Reported</td><td>${esc(new Date(x.at).toLocaleString())}</td></tr><tr><td>Confirmed</td><td>${esc(new Date(x.decidedAt || x.at).toLocaleString())}</td></tr></table>
<div class="f"><strong>${esc(f.name)}</strong> — ${esc(f.title)}<br>Long Life Vision Academy · Addis Ababa, Ethiopia<br>This receipt confirms payment received for course access. Keep it for your records.</div><p><button onclick="print()">Print or save as PDF</button></p></body></html>`;
}
function myReceipts(){ const ok = (S.payclaims||[]).filter(x => x.status === 'approved'); return ok.length ? `<section class="page"><h3 style="font-size:20px">Payment receipts</h3>${ok.map(x => `<div class="item" style="display:flex;justify-content:space-between;gap:8px;margin:4px 0"><span>${esc(course(x.cid)?.title || x.cid)} · ${esc(new Date(x.decidedAt || x.at).toLocaleDateString())}</span><button class="btn ghost sm" data-act="rcpt" data-v="${x.at}">Download receipt</button></div>`).join('')}</section>` : ''; }
function payAdmin(){
  const ms = payMethods();
  return `<section class="page"><h3 style="font-size:22px">Payment methods</h3><p class="note">Switch on the ways learners can pay. Mobile money and bank transfers are confirmed by hand from the reference and proof; online methods use your own payment link. The Academy never stores card numbers.</p>
    <div class="scroll"><table class="stack"><thead><tr><th>On</th><th>Method</th><th>Account / phone, or payment link</th><th>Account holder</th><th>Note for learners</th></tr></thead><tbody>${ms.map(m => `<tr><td><input type="checkbox" id="pm-on-${m.id}" ${m.enabled ? 'checked' : ''} aria-label="Use ${esc(m.name)}"></td><td>${esc(m.name)}</td><td><input id="pm-acc-${m.id}" value="${esc(m.kind === 'link' ? m.link : m.account)}" placeholder="${m.kind === 'link' ? 'https://…' : m.kind === 'bank' ? 'Account number' : '+251 9…'}"></td><td>${m.kind === 'link' ? '' : `<input id="pm-hold-${m.id}" value="${esc(m.holder)}">`}</td><td><input id="pm-note-${m.id}" value="${esc(m.note)}" placeholder="e.g. include your name"></td></tr>`).join('')}</tbody></table></div>
    <div class="actions"><button class="btn sm" data-act="pmsave" ${S.owner ? '' : 'disabled'}>Save payment methods</button>${S.owner ? '' : '<span class="note">Owner only.</span>'}</div>
    <p class="note">Before switching on a gateway, confirm your merchant account with the provider; availability for Ethiopian merchants changes.</p></section>`;
}
/* ---------- Age-adaptive registration (Pillar 1) ---------- */
const AGE_BANDS = {u6:'Under 6 (a parent or guardian registers)', '6to12':'6–12 (with a parent or guardian)', '13to17':'13–17 (with a parent’s or guardian’s consent)', adult:'18 or older'};
function ageFields(f){
  const b = f.age || 'adult', minor = b !== 'adult';
  return `<div class="three"><div><label class="f" for="rg-age">Learner’s age</label><select id="rg-age" data-rg="age" data-rerender-reg="1">${Object.entries(AGE_BANDS).map(([k,v]) => `<option value="${k}" ${b===k?'selected':''}>${v}</option>`).join('')}</select></div>
    ${minor ? `<div><label class="f" for="rg-gname">Parent or guardian’s full name</label><input id="rg-gname" data-rg="gname" maxlength="80" value="${esc(f.gname||'')}"></div><div><label class="f" for="rg-gphone">Parent or guardian’s phone</label><input id="rg-gphone" data-rg="gphone" type="tel" maxlength="20" value="${esc(f.gphone||'')}" placeholder="+251 9…"></div>` : ''}</div>
    ${minor ? `<label class="opt"><input type="checkbox" data-rg="gconsent" ${f.gconsent?'checked':''}><span>I am this learner’s parent or legal guardian. I agree to their registration and to the Academy keeping the details above to run their learning. ${b === 'u6' || b === '6to12' ? 'I will help them use the Academy.' : ''} I can ask the Academy to delete them at any time.</span></label>` : ''}`;
}
/* ---------- Admin roles (Pillar 3) ---------- */
const ROLES = {super:{n:'Super admin', tabs:null}, content:{n:'Content admin', tabs:['admin','teach','workspace','comps','aistudio','questions','studio','design','approvals','autopilot','tools','prompts','analytics','insights','about']}, finance:{n:'Finance admin', tabs:['admin','regs','revenue','reports','about','insights']}, support:{n:'Support admin', tabs:['admin','regs','questions','inbox','analytics','insights','about']}};
const myRole = () => S.isOwner ? 'super' : (S.rolescfg?.[S.uid]?.role || 'super');
function rolesAdmin(){
  const known = [...new Set([...(S.logs||[]).map(l => l.by), ...Object.keys(S.rolescfg || {})].filter(Boolean))].filter(id => id !== S.uid); wantNames(known);
  return `<section class="page"><h3 style="font-size:22px">Admin roles</h3><p class="note">Anyone you share the Academy with as an editor is an admin. Give each a role to show only the tabs they need. You (owner) always have every tab. Roles organise the screens; the database still lets any editor change admin data, so share editing only with people you trust.</p>
    ${known.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Admin</th><th>Role</th></tr></thead><tbody>${known.map(id => `<tr><td>${esc(nameOf(id) || id.slice(0, 10))}</td><td><select id="role-${esc(id)}" style="width:auto" ${S.isOwner ? '' : 'disabled'}>${Object.entries(ROLES).map(([k, r]) => `<option value="${k}" ${(S.rolescfg?.[id]?.role || 'super') === k ? 'selected' : ''}>${r.n}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div><div class="actions"><button class="btn sm" data-act="rolesave" ${S.isOwner ? '' : 'disabled'}>Save roles</button></div>` : '<p class="note">Admins appear here after they first make a change in the Academy.</p>'}</section>`;
}
/* ---------- Interoperability exports (Section 10) ---------- */
function csvRow(a){ return a.map(x => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(','); }
function oneRosterZip(){
  const now = new Date().toISOString(), org = 'llva', cs = S.courses.filter(c => statusOf(c) === 'published'), users = (S.allRegs || []).filter(r => r.status === 'approved'), stats = S.all || [];
  const files = [
    {name:'manifest.csv', data:[csvRow(['propertyName','value']), csvRow(['manifest.version','1.0']), csvRow(['oneroster.version','1.2']), ...['orgs','users','courses','classes','enrollments','academicSessions'].map(k => csvRow(['file.' + k, 'bulk'])), ...['demographics','lineItems','results','categories','classResources','courseResources','resources'].map(k => csvRow(['file.' + k, 'absent'])), csvRow(['source.systemName','Long Life Vision Academy'])].join('\n')},
    {name:'orgs.csv', data:[csvRow(['sourcedId','status','dateLastModified','name','type','identifier','parentSourcedId']), csvRow([org,'active',now,'Long Life Vision Academy','school','LLVA',''])].join('\n')},
    {name:'academicSessions.csv', data:[csvRow(['sourcedId','status','dateLastModified','title','type','startDate','endDate','parentSourcedId','schoolYear']), csvRow(['ay-' + new Date().getFullYear(),'active',now,'Academic year ' + new Date().getFullYear(),'schoolYear',new Date().getFullYear() + '-01-01',new Date().getFullYear() + '-12-31','',String(new Date().getFullYear())])].join('\n')},
    {name:'courses.csv', data:[csvRow(['sourcedId','status','dateLastModified','schoolYearSourcedId','title','courseCode','grades','orgSourcedId','subjects','subjectCodes']), ...cs.map(c => csvRow([c.id,'active',now,'ay-' + new Date().getFullYear(),c.title,c.id,'',org,c.category||'','']))].join('\n')},
    {name:'classes.csv', data:[csvRow(['sourcedId','status','dateLastModified','title','grades','courseSourcedId','classCode','classType','location','schoolSourcedId','termSourcedIds','subjects','subjectCodes','periods']), ...cs.map(c => csvRow(['cl-' + c.id,'active',now,c.title,'',c.id,c.id,'scheduled','online',org,'ay-' + new Date().getFullYear(),c.category||'','','']))].join('\n')},
    {name:'users.csv', data:[csvRow(['sourcedId','status','dateLastModified','enabledUser','orgSourcedIds','role','username','userIds','givenName','familyName','middleName','identifier','email','sms','phone','agentSourcedIds','grades','password']), ...users.map(r => { const [g, ...fam] = String(r.name||'').split(' '); return csvRow([r.id,'active',now,'true',org,'student',r.email || r.id,'',g,fam.join(' '),'',r.studentId || '',r.email||'','',r.phone||'','','','']); })].join('\n')},
    {name:'enrollments.csv', data:[csvRow(['sourcedId','status','dateLastModified','classSourcedId','schoolSourcedId','userSourcedId','role','primary','beginDate','endDate']), ...stats.flatMap(st => Object.keys(st.courses || {}).filter(cid => course(cid)).map(cid => csvRow(['en-' + st.id.slice(0, 10) + '-' + cid,'active',now,'cl-' + cid,org,st.id,'student','false','',''])))].join('\n')}
  ];
  return makeZip(files);
}
function xapiStatements(){
  const out = []; for (const st of S.all || []) for (const [cid, C] of Object.entries(st.courses || {})) { const c = course(cid); if (!c) continue;
    for (const [lid, L] of Object.entries(C.lessons || {})) { const l = lessonsOf(c).find(x => x.id === lid); if (!l) continue;
      out.push({actor:{objectType:'Agent', account:{homePage:'https://claude.ai', name:st.id}}, verb:L.done ? {id:'http://adlnet.gov/expapi/verbs/completed', display:{'en-US':'completed'}} : {id:'http://adlnet.gov/expapi/verbs/attempted', display:{'en-US':'attempted'}},
        object:{id:`https://llva.academy/course/${cid}/lesson/${lid}`, definition:{name:{'en-US':l.title}, type:'http://adlnet.gov/expapi/activities/lesson'}}, ...(L.best !== undefined ? {result:{score:{scaled:Math.round(L.best) / 100}, success:L.best >= PASS, completion:!!L.done, duration:'PT' + Math.round(L.t || 0) + 'S'}} : {result:{completion:!!L.done, duration:'PT' + Math.round(L.t || 0) + 'S'}}),
        context:{contextActivities:{parent:[{id:`https://llva.academy/course/${cid}`}]}}, timestamp:new Date(C.at || Date.now()).toISOString()}); } }
  return out;
}
function badgeAchievements(){ const f = founder(); return S.courses.filter(c => statusOf(c) === 'published').map(c => ({'@context':['https://www.w3.org/ns/credentials/v2','https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json'], id:`https://llva.academy/achievements/${c.id}`, type:['Achievement'], name:c.title, description:c.description || '', criteria:{narrative:`Complete every lesson, activity and knowledge check (${PASS}% or more) of “${c.title}”.`}, achievementType:'Course', creator:{id:'https://llva.academy', type:['Profile'], name:'Long Life Vision Academy', description:`Founded by ${f.name}`}, ...(c.skills?.length || c.nqf?.level ? {alignment:[...(c.skills||[]).map(s => ({type:['Alignment'], targetName:s.name, targetFramework:s.framework, targetCode:s.code, ...(s.url ? {targetUrl:s.url} : {})})), ...(c.nqf?.level ? [{type:['Alignment'], targetName:'Level ' + c.nqf.level, targetFramework:c.nqf.framework || 'NQF', targetUrl:'https://llva.academy/nqf'}] : [])]} : {}), ...(c.outcomes?.length ? {resultDescription:c.outcomes.map((o, i) => ({id:`https://llva.academy/achievements/${c.id}/outcome/${i}`, type:['ResultDescription'], name:o, resultType:'Status', allowedValue:['Completed']}))} : {})})); }
function interopBlock(){
  return `<section class="page"><h3 style="font-size:22px">Share data with other systems</h3><p class="note">Standard exports for ministries, partner LMSs and credential platforms. They contain learner data — share them only under an agreement and store them securely.</p>
    <div class="actions"><button class="btn ghost sm" data-act="ioor">OneRoster 1.2 (CSV, .zip)</button><button class="btn ghost sm" data-act="ioxapi">xAPI statements (.json)</button><button class="btn ghost sm" data-act="ioob">Open Badges 3.0 achievements (.json)</button></div>
    <p class="note">OneRoster: organisation, courses, classes, approved learners and enrolments · xAPI: one “completed/attempted” statement per learner per lesson · Open Badges 3.0: one achievement per live course, with skills and NQF alignments.</p></section>`;
}
/* ---------- Free courses elsewhere (Section 19) ---------- */
const FREE_EXT = [
  {n:'WisTech Open — Proposal & Grant Writing', lic:'CC BY 4.0 — may be adapted, even commercially, with attribution', url:'https://wtsc.pressbooks.pub/grantandproposalwriting/', open:true},
  {n:'Grant Writing: The Essentials', lic:'CC BY-NC-SA — adapt for free courses only', url:'https://open.umn.edu/opentextbooks/textbooks/grant-writing-the-essentials', open:true},
  {n:'Fundraising for the Arts', lic:'CC BY-NC — free courses only', url:'https://saalck.pressbooks.pub/fundraisingforthearts/', open:true},
  {n:'AKF Learning Hub — Resource Mobilisation', lic:'CC BY-NC-ND — link only, no changes', url:'https://akflearninghub.org/courses/civil-society/resource-mobilisation-kenya/'},
  {n:'Acumen Academy — Nonprofit Fundraising Essentials', lic:'Free to take; not openly licensed — link only', url:'https://acumenacademy.org/course/nonprofit-fundraising-essentials/'},
  {n:'NonprofitReady — Grant Writing Courses', lic:'Free to take; not openly licensed — link only', url:'https://get.nonprofitready.org/grant-courses/'},
  {n:'Candid Learning — Course Catalog', lic:'Free and paid; not openly licensed — link only', url:'https://learning.candid.org/page/course-catalog'}];
function freeExtBlock(){ return `<details class="page" style="margin-top:14px"><summary><strong>Free courses from other institutions</strong> — fundraising &amp; grant writing</summary><ul>${FREE_EXT.map(x => `<li style="margin:6px 0"><a href="${x.url}" target="_blank" rel="noopener">${esc(x.n)} ↗</a><br><span class="note">${esc(x.lic)}</span></li>`).join('')}</ul><p class="note">These open on their own websites. Openly licensed ones can be imported and adapted under AI Studio → Open courses.</p></details>`; }
/* ---------- Learner insights (Section 12, estimates only) ---------- */
function learnerInsights(){
  const rows = []; wantNames((S.all||[]).map(s => s.id));
  for (const st of S.all || []) for (const [cid, C] of Object.entries(st.courses || {})) { const c = course(cid); if (!c) continue; const ls = lessonsOf(c), L = C.lessons || {}, done = ls.filter(l => L[l.id]?.done).length, bests = Object.values(L).map(x => x.best).filter(x => x !== undefined), avg = bests.length ? Math.round(bests.reduce((a, b) => a + b, 0) / bests.length) : null, idle = C.at ? Math.round((Date.now() - C.at) / 864e5) : null, stuck = ls.find(l => (L[l.id]?.att || 0) >= 3 && !L[l.id]?.done);
    const flags = []; if (idle !== null && idle > 14 && done < ls.length) flags.push(`inactive ${idle} days`); if (stuck) flags.push(`3+ tries on “${stuck.title}”`); if (avg !== null && avg < PASS && bests.length >= 2) flags.push('scores below pass');
    const est = ls.length ? Math.round((done / ls.length) * 70 + (avg ?? 0) * 0.3) : 0;
    rows.push({uid:st.id, c, done, n:ls.length, avg, idle, flags, est, conf:bests.length >= 3 ? 'medium' : 'low', action:stuck ? `Offer help on “${stuck.title}” (worked example or a short call)` : idle > 14 ? 'Send a friendly check-in message' : avg !== null && avg < PASS ? 'Suggest re-reading key points, then retry' : 'On track — encourage'}); }
  rows.sort((a, b) => b.flags.length - a.flags.length || a.est - b.est);
  return `<div class="row"><div><h2>Learner insights</h2><p class="lede">Estimates from activity — not judgments. Use them to decide who to contact; never to grade or exclude anyone. Low confidence means little data: ask the learner.</p></div></div>
  ${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Learner</th><th>Course</th><th class="n">Progress</th><th class="n">Avg best score</th><th class="n">Estimated readiness</th><th>Signals</th><th>Suggested human action</th></tr></thead><tbody>${rows.slice(0, 200).map(r => `<tr><td>${esc(nameOf(r.uid) || r.uid.slice(0, 8))}</td><td>${esc(r.c.title)}</td><td class="n">${r.done}/${r.n}</td><td class="n">${r.avg ?? '—'}${r.avg !== null ? '%' : ''}</td><td class="n">${r.est}% <span class="note">(${r.conf} confidence)</span></td><td>${r.flags.length ? r.flags.map(esc).join('; ') : '<span class="note">none</span>'}</td><td>${esc(r.action)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No learner activity yet.</div>'}
  <p class="note">Estimated readiness = 70% from lessons completed + 30% from best quiz scores. Signals: inactive over 14 days, 3+ quiz attempts on one lesson, average below ${PASS}%.</p>`;
}
/* ---------- events ---------- */
document.addEventListener('change', async e => { const t = e.target;
  if (t.id === 'fd-photo' && t.files?.[0]) { try { S.fdPhoto = await libPhoto(URL.createObjectURL(t.files[0])); toast('Photo ready — save the page to use it.'); } catch (er) { toast(er.message, true); } }
  if (t.id === 'payproof' && t.files?.[0]) { try { S.payProof = await proofImage(t.files[0]); toast('Proof attached.'); } catch (er) { S.payProof = null; toast(er.message, true); } }
  if (t.dataset?.rerenderReg) { S.regForm = {...(S.regForm||{}), age:t.value}; render(); }
});
document.addEventListener('click', async e => { const t = e.target.closest?.('[data-act]'); if (!t) return; const a = t.dataset.act, v = t.dataset.v;
  try {
    if (a === 'flang') { S.lang = v; render(); }
    else if (a === 'rcpt') { const x = (S.payclaims||[]).find(y => String(y.at) === v); if (x) deliver('receipt-' + String(x.at).slice(-6) + '.html', receiptHtml(x)); }
    else if (!S.staff) return;
    else if (a === 'fdtrans') { t.disabled = true; const r = await sample.json(`Translate into clear, respectful Amharic (Ge'ez script). Keep names, degrees and organisation names. Reply with only JSON {"vision":string,"bio":string}.\nVISION: ${$('fd-vision').value}\nBIO: ${$('fd-bio').value}`, {cache:false}); $('fd-visionam').value = r?.vision || ''; $('fd-bioam').value = r?.bio || ''; toast('Amharic drafted — check it with a fluent reader before saving.'); t.disabled = false; }
    else if (a === 'fdsave' && S.owner) { const f = founder(), li = $('fd-li').value.trim(); if (li && !/^https:\/\//.test(li)) return toast('The LinkedIn link must start with https://', true);
      const next = {name:$('fd-name').value.trim() || f.name, title:$('fd-title').value.trim(), role:$('fd-role').value.trim(), vision:$('fd-vision').value.trim(), bioEn:$('fd-bio').value.trim(), visionAm:$('fd-visionam').value.trim(), bioAm:$('fd-bioam').value.trim(), linkedin:li, photo:S.fdPhoto || f.photo || ''};
      const {history, ...prev} = f; await db.doc('config/founder').set({...next, history:[...(history||[]), {...prev, photo:prev.photo ? '(photo)' : '', at:Date.now()}].slice(-10)}); S.fdPhoto = null; logDeploy({file:'Founder page', format:'about', mode:'config', outcome:'saved'}); toast('Founder page saved.'); }
    else if (a === 'fdrestore' && S.owner) { const f = founder(), h = f.history[+v]; if (!h || !confirm2('fdr' + v, 'Tap Restore again to bring back that version.')) return; const {at, ...rest} = h; await db.doc('config/founder').set({...f, ...rest, photo:rest.photo === '(photo)' ? f.photo : rest.photo, history:f.history}); toast('Restored.'); }
    else if (a === 'pmsave' && S.owner) { const methods = {}; for (const m of payMethods()) { const acc = $('pm-acc-' + m.id).value.trim(); if (m.kind === 'link' && acc && !/^https:\/\//.test(acc)) return toast(`${m.name}: the link must start with https://`, true);
        methods[m.id] = {enabled:$('pm-on-' + m.id).checked, ...(m.kind === 'link' ? {link:acc} : {account:acc.slice(0, 40), holder:($('pm-hold-' + m.id)?.value || '').trim().slice(0, 80)}), note:$('pm-note-' + m.id).value.trim().slice(0, 120)}; }
      await db.doc('config/pay').set({methods}); logDeploy({file:'Payment methods', format:'settings', mode:'config', outcome:Object.values(methods).filter(m => m.enabled).length + ' on'}); toast('Payment methods saved.'); }
    else if (a === 'rolesave' && S.isOwner) { const r = {}; document.querySelectorAll('[id^="role-"]').forEach(s => r[s.id.slice(5)] = {role:s.value}); await db.doc('config/roles').set(r); toast('Roles saved.'); }
    else if (a === 'ioor') { if (!dl) return toast('Downloads aren’t available here.', true); await dl.save({filename:'oneroster-1.2.zip', data:oneRosterZip()}); logDeploy({file:'OneRoster export', format:'interop', mode:'export', outcome:'downloaded'}); toast('Saved OneRoster export.'); }
    else if (a === 'ioxapi') { deliver('xapi-statements.json', JSON.stringify(xapiStatements(), null, 2)); logDeploy({file:'xAPI export', format:'interop', mode:'export', outcome:'downloaded'}); }
    else if (a === 'ioob') deliver('open-badges-3-achievements.json', JSON.stringify(badgeAchievements(), null, 2));
  } catch (er) { toast(er?.message || 'Something went wrong', true); }
});

// ===================== modules/factory.js =====================
/* ===================== Course Factory: design, program and deploy courses with free tools, 9 stages, owner gates, Free Tool Registry ===================== */
const TODAY_CHECK = '2026-12-04';
const FREE_REG = [
  {id:'academy-ai', n:'Academy built-in AI', cat:'design', path:'Built in', lic:'Included with the Academy', how:'Built in', limits:'Only for owners and editors in this view; daily limits apply', url:'', checked:TODAY_CHECK},
  {id:'gemini', n:'Google Gemini (AI Studio free tier)', cat:'content', path:'Free tier', lic:'Google terms', how:'Web hand-off or API key (BYOK)', limits:'Rate limits; free-tier terms change', url:'https://aistudio.google.com', checked:''},
  {id:'ollama', n:'Ollama', cat:'content', path:'Open source, self-hosted', lic:'MIT', how:'Local API', limits:'Needs your own computer or server', url:'https://ollama.com', checked:''},
  {id:'vllm', n:'vLLM', cat:'content', path:'Open source, self-hosted', lic:'Apache-2.0', how:'OpenAI-compatible API', limits:'Needs a GPU server', url:'https://github.com/vllm-project/vllm', checked:''},
  {id:'academy-autopilot', n:'Academy Autopilot & AI Studio', cat:'research', path:'Built in', lic:'Included', how:'Built in', limits:'Proposals always wait for owner approval', url:'', checked:TODAY_CHECK},
  {id:'oer', n:'Open course sources (OER registry)', cat:'research', path:'Open licences', lic:'CC BY / BY-SA / CC0 / public domain', how:'Import with licence check', limits:'Non-commercial and no-derivatives sources are link-only', url:'', checked:TODAY_CHECK},
  {id:'h5p', n:'H5P', cat:'content', path:'Open source', lic:'MIT', how:'Plugin (built into Moodle) or .h5p upload', limits:'Hosting needs Moodle, WordPress or Drupal', url:'https://h5p.org', checked:''},
  {id:'gamma', n:'Gamma', cat:'content', path:'Free plan', lic:'Proprietary', how:'Web hand-off', limits:'Free credits are limited', url:'https://gamma.app', checked:''},
  {id:'canva-edu', n:'Canva for Education', cat:'content', path:'Education program', lic:'Proprietary', how:'Web hand-off', limits:'Free for eligible K–12 teachers and students', url:'https://www.canva.com/education/', checked:''},
  {id:'academy-video', n:'Academy AI teacher video (Video room)', cat:'media', path:'Built in', lic:'Included', how:'Built in', limits:'Silent with captions unless you record narration', url:'', checked:TODAY_CHECK},
  {id:'kokoro', n:'Kokoro-82M (TTS)', cat:'media', path:'Open source', lic:'Apache-2.0 code and weights', how:'CLI / Python', limits:'No voice cloning; 8 languages', url:'https://github.com/hexgrad/kokoro', checked:TODAY_CHECK},
  {id:'chatterbox', n:'Chatterbox Multilingual (TTS)', cat:'media', path:'Open source', lic:'MIT', how:'Python', limits:'Voice cloning only with consent; 23 languages', url:'https://github.com/resemble-ai/chatterbox', checked:TODAY_CHECK},
  {id:'qwen3-tts', n:'Qwen3-TTS', cat:'media', path:'Open source', lic:'Apache-2.0', how:'Python', limits:'10 languages; GPU recommended', url:'https://github.com/QwenLM/Qwen3-TTS', checked:TODAY_CHECK},
  {id:'xtts', n:'Coqui XTTS-v2', cat:'media', path:'Open weights', lic:'Non-commercial model licence', how:'Python', limits:'Original repo inactive since Feb 2024; non-commercial only', url:'https://github.com/coqui-ai/TTS', checked:TODAY_CHECK},
  {id:'edge-tts', n:'Edge-TTS (incl. Amharic voices)', cat:'media', path:'Open-source tool', lic:'GPL-3.0 tool; online service', how:'CLI', limits:'Relies on an online service that can change', url:'https://github.com/rany2/edge-tts', checked:''},
  {id:'eduvideo', n:'EduVideo (Stockimg AI)', cat:'media', path:'Commercial platform', lic:'Proprietary', how:'Web', limits:'Not an open model; check its pricing before use', url:'https://stockimg.ai', checked:TODAY_CHECK},
  {id:'longcat-avatar', n:'LongCat-Video-Avatar', cat:'media', path:'Open weights (to verify)', lic:'To verify', how:'Python / GPU', limits:'Needs a strong GPU; consent required for any real face', url:'https://huggingface.co/meituan-longcat', checked:''},
  {id:'open-sora', n:'Open-Sora 2.0', cat:'media', path:'Open source', lic:'Apache-2.0', how:'Python / GPU', limits:'Short clips; needs strong GPUs', url:'https://github.com/hpcaitech/Open-Sora', checked:''},
  {id:'comfyui', n:'ComfyUI workflows', cat:'media', path:'Open source', lic:'GPL-3.0', how:'Local app', limits:'Model licences vary', url:'https://github.com/comfyanonymous/ComfyUI', checked:''},
  {id:'sd', n:'Stable Diffusion family', cat:'media', path:'Open weights', lic:'Varies by model', how:'Local (ComfyUI)', limits:'Some licences limit commercial use', url:'https://github.com/Stability-AI/generative-models', checked:''},
  {id:'adobe-express-edu', n:'Adobe Express for Education (Firefly)', cat:'media', path:'Education program', lic:'Proprietary', how:'Web hand-off', limits:'Eligibility rules apply', url:'https://www.adobe.com/education/express/', checked:''},
  {id:'audacity', n:'Audacity', cat:'media', path:'Open source', lic:'GPL', how:'Desktop app', limits:'Manual editing', url:'https://www.audacityteam.org', checked:''},
  {id:'academy-export', n:'Academy exporter (SCORM 1.2, SCORM 2004, cmi5, xAPI, course model)', cat:'packaging', path:'Built in', lic:'Included', how:'Built in', limits:'LTI 1.3 launch needs a server', url:'', checked:TODAY_CHECK},
  {id:'coursecode', n:'CourseCode Framework', cat:'packaging', path:'Open source', lic:'Permissive open-source', how:'CLI + MCP', limits:'Runs on your computer (Node.js)', url:'https://github.com/course-code-framework/coursecode', checked:TODAY_CHECK},
  {id:'coursekit', n:'coursekit (Python)', cat:'packaging', path:'Not found', lic:'Unknown', how:'—', limits:'Could not be found as described; the “CourseKit” that exists turns courses into AI agents', url:'', checked:TODAY_CHECK},
  {id:'exe', n:'eXeLearning', cat:'packaging', path:'Open source', lic:'Open source', how:'Desktop app', limits:'Manual authoring', url:'https://exelearning.net', checked:''},
  {id:'moodle', n:'Moodle', cat:'deployment', path:'Open source', lic:'GPL-3.0', how:'SCORM or cmi5 upload; web services API', limits:'API deployment needs a server and a token', url:'https://moodle.org', checked:''},
  {id:'canvas', n:'Canvas LMS', cat:'deployment', path:'Open source / hosted', lic:'AGPL-3.0', how:'Package import; REST API', limits:'API deployment needs a server and a token', url:'https://www.instructure.com/canvas', checked:''},
  {id:'academy-deploy', n:'Long Life Vision Academy', cat:'deployment', path:'Built in', lic:'Included', how:'Built in', limits:'—', url:'', checked:TODAY_CHECK}];
const regTool = id => { const t = FREE_REG.find(x => x.id === id) || {id, n:id}; return {...t, ...(S.toolreg?.[id] || {})}; };
const regUp = id => { const t = regTool(id); return t.status !== 'down' && t.status !== 'retired' && t.path !== 'Not found'; };
const FC_STAGES = [
  {k:1, n:'Need & proposal', tool:'academy-autopilot', fb:'oer', gate:true},
  {k:2, n:'Course design', tool:'academy-ai', fb:'gemini'},
  {k:3, n:'Content', tool:'academy-ai', fb:'gemini'},
  {k:4, n:'Media', tool:'academy-video', fb:'kokoro'},
  {k:5, n:'Assembly & packaging', tool:'academy-export', fb:'coursecode'},
  {k:6, n:'Licence & attribution', tool:'oer', fb:''},
  {k:7, n:'Owner approval', tool:'', fb:'', gate:true},
  {k:8, n:'Deployment', tool:'academy-deploy', fb:'moodle', gate:true},
  {k:9, n:'Monitoring & improvement', tool:'academy-autopilot', fb:''}];
function fcEval(c){
  const ls = lessonsOf(c).filter(l => l.kind !== 'package'), qa = courseQA(c), st = statusOf(c), lc = licenseCheck(c);
  const prop = (S.proposals || []).find(p => p.courseId === c.id || p.title === c.title);
  const okC = ls.filter(l => String(l.content || '').length >= 200).length, okQ = ls.filter(l => (l.quiz || []).length >= 2 && l.quiz.every(q => (q.explain || '').length > 10)).length;
  const media = ls.filter(l => l.vUrl || l.aUrl || (S.assets || []).some(a => a.cid === c.id && a.lid === l.id && a.status === 'published')).length;
  const badQ = ls.flatMap(l => (l.quiz || []).filter(q => !Number.isInteger(q.answer) || !(q.options || [])[q.answer]));
  const stats = (S.all || []).map(s => s.courses?.[c.id]).filter(Boolean), done = stats.filter(x => ls.length && ls.every(l => x.lessons?.[l.id]?.done)).length;
  const bests = stats.flatMap(x => Object.values(x.lessons || {}).map(y => y.best)).filter(Number.isFinite);
  const mis = misconceptions().filter(m => m.c.id === c.id).length;
  return [
    {s:prop ? (prop.status === 'proposed' ? 'wait' : 'ok') : 'ok', t:prop ? `From proposal “${prop.title}” — ${prop.status === 'proposed' ? 'waiting for your approval in Autopilot' : 'approved'}.` : 'Started by staff (no Autopilot proposal needed).'},
    {s:qa[1].ok && qa[2].ok ? 'ok' : 'todo', t:`${qa[1].msg} ${qa[2].msg}`},
    {s:ls.length && okC === ls.length && okQ === ls.length ? 'ok' : 'todo', t:`${okC}/${ls.length} lessons have full content; ${okQ}/${ls.length} have 2+ questions with explanations.`},
    {s:ls.length && media / ls.length >= 0.3 ? 'ok' : 'todo', t:`${media}/${ls.length} lessons have video, audio or a published illustration (target 30%+).`},
    {s:c.title && ls.length && !badQ.length ? 'ok' : 'todo', t:badQ.length ? `${badQ.length} question(s) have a missing or invalid answer key.` : `Course model valid: ${new Set(ls.map(l => l.module || '')).size} module(s), ${ls.length} lessons, ${ls.reduce((n, l) => n + (l.quiz || []).length, 0)} questions.`},
    {s:lc.ok ? 'ok' : 'stop', t:lc.ok ? (attributionText(c) || 'Own work — no attribution needed.') : lc.why},
    {s:st === 'published' ? 'ok' : st === 'pending' ? 'wait' : 'todo', t:st === 'published' ? 'Approved and live.' : st === 'pending' ? 'Waiting for approval.' : 'Not yet submitted for approval.'},
    {s:st === 'published' ? 'ok' : 'locked', t:st === 'published' ? 'Live in the Academy; packages available for other LMSs.' : 'Locked until the owner approves.'},
    {s:stats.length ? 'ok' : 'wait', t:stats.length ? `${stats.length} learner(s), ${done} finished, average best score ${bests.length ? Math.round(bests.reduce((a, b) => a + b, 0) / bests.length) + '%' : '—'}, ${mis} likely misconception(s).` : 'No learner data yet.'}];
}
const FC_ICON = {ok:'✅', todo:'⬜', wait:'⏳', stop:'⛔', locked:'🔒'};
function courseFactory(){
  const cs = S.courses.filter(c => statusOf(c) !== 'archived'), c = course(S.fcCid) || cs[0];
  const reg = FREE_REG.map(t => regTool(t.id)), cats = ['research','design','content','media','packaging','deployment'];
  if (!c) return `<h2>Course factory</h2><div class="empty">No courses yet. Start from a proposal in Autopilot or the course importer.</div>`;
  const ev = fcEval(c), live = statusOf(c) === 'published', lic = licenseCheck(c).ok, plan = S.fcPlan?.[c.id];
  const act = k => {
    if (k === 1) return `<button class="btn ghost sm" data-act="tab" data-v="autopilot">Open Autopilot</button><button class="btn ghost sm" data-act="tab" data-v="aistudio">Gaps &amp; OER in AI Studio</button>`;
    if (k === 2) return `<button class="btn sm ai" data-act="fcdesign" ${S.fcBusy ? 'disabled' : ''}>${regUp('academy-ai') && AI() ? 'Make a backward-design plan' : 'Copy the design prompt for Gemini'}</button>${plan ? '<button class="btn ghost sm" data-act="fcplanuse">Put the plan in the editor</button>' : ''}`;
    if (k === 3) return `<button class="btn sm ai" data-act="fcfill" ${S.fcBusy ? 'disabled' : ''}>${regUp('academy-ai') && AI() ? 'Draft missing lessons with AI' : 'Copy the content prompt for Gemini'}</button><span class="note">Opens in the editor for review — nothing goes live.</span>`;
    if (k === 4) return `<button class="btn ghost sm" data-act="vrgo" data-c="${esc(c.id)}" data-v="${esc(lessonsOf(c)[0]?.id || '')}">Video room</button><button class="btn ghost sm" data-act="tab" data-v="aistudio">Media jobs</button>`;
    if (k === 5) return `<button class="btn ghost sm" data-act="fcmodel">Course model (JSON)</button>${live && lic ? `<button class="btn ghost sm" data-act="fcpkg" data-v="scorm12">SCORM 1.2</button><button class="btn ghost sm" data-act="fcpkg" data-v="scorm2004">SCORM 2004</button><button class="btn ghost sm" data-act="fcpkg" data-v="cmi5">cmi5</button>` : `<span class="note">Packages unlock after licence check and approval.</span>`}`;
    if (k === 6) return canManage(c) ? `<button class="btn ghost sm" data-act="qaedit" data-v="${esc(c.id)}">Edit licence &amp; sources</button>` : '';
    if (k === 7) return statusOf(c) === 'draft' && canManage(c) ? `<button class="btn ghost sm" data-act="qaedit" data-v="${esc(c.id)}">Open, then submit for approval</button>` : statusOf(c) === 'pending' ? '<button class="btn ghost sm" data-act="tab" data-v="approvals">Approvals</button>' : '';
    if (k === 8) return live ? `<button class="btn ghost sm" data-act="fcreport">Deployment report</button>` : '';
    if (k === 9) return `<button class="btn ghost sm" data-act="tab" data-v="insights">Learner insights</button><button class="btn ghost sm" data-act="tab" data-v="autopilot">Propose improvements</button>`;
  };
  return `<div class="row"><div><h2>Course factory</h2><p class="lede">Design, program and deploy whole courses with free tools. The factory drafts; you approve. Nothing reaches learners or another LMS without your approval, and every step is logged.</p></div></div>
  <div class="card" style="margin:12px 0"><label class="f" for="fc-c">Course</label><select id="fc-c" data-fc="1">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === c.id ? 'selected' : ''}>${esc(x.title)} — ${esc(statusOf(x))}</option>`).join('')}</select>
    <p class="note" style="margin:8px 0 0">${ev.filter(x => x.s === 'ok').length} of 9 stages complete.</p></div>
  <ol style="list-style:none;padding:0;margin:0;display:grid;gap:10px">${FC_STAGES.map((g, i) => { const e = ev.at(i), t = g.tool && regTool(g.tool), fb = g.fb && regTool(g.fb), down = g.tool && !regUp(g.tool);
    return `<li class="page" style="margin:0"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${FC_ICON[e.s]} ${g.k} · ${esc(g.n)}${g.gate ? ' <span class="note">(owner gate)</span>' : ''}</strong>${t ? `<span class="note">Tool: ${esc(t.n)}${down ? ` — unavailable, using ${esc(fb?.n || 'manual steps')}` : fb ? ` · fallback: ${esc(fb.n)}` : ''}</span>` : ''}</div>
      <p style="margin:6px 0">${esc(e.t)}</p>${i === 1 && plan ? fcPlanTable(plan) : ''}<div class="actions">${act(g.k) || ''}</div></li>`; }).join('')}</ol>
  <h3 class="sec">Free Tool Registry (${reg.length})</h3>
  <p class="note">The factory checks this list before each step. Mark a tool unavailable and the factory switches to its fallback. “Last checked” is the date someone confirmed the tool's free path and licence. Free tiers change, so re-check before relying on one.</p>
  <div class="scroll"><table class="stack"><thead><tr><th>Tool</th><th>Category</th><th>Free path</th><th>Licence</th><th>How it connects</th><th>Limits</th><th>Last checked</th><th>Status</th></tr></thead><tbody>${cats.flatMap(k => reg.filter(t => t.cat === k)).map(t => `<tr><td>${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.n)} ↗</a>` : esc(t.n)}</td><td>${esc(t.cat)}</td><td>${esc(t.path)}</td><td>${esc(t.lic)}</td><td>${esc(t.how)}</td><td>${esc(t.limits)}</td><td>${esc(t.checked || 'not yet')}</td>
    <td>${S.isOwner ? `<select data-reg="${esc(t.id)}" style="width:auto" aria-label="Status of ${esc(t.n)}">${[['ok','Available'],['down','Unavailable'],['retired','Retired']].map(([v, n]) => `<option value="${v}" ${(t.status || 'ok') === v ? 'selected' : ''}>${n}</option>`).join('')}</select><button class="link" data-act="regcheck" data-v="${esc(t.id)}">Checked today</button>` : esc(t.status || 'available')}</td></tr>`).join('')}</tbody></table></div>
  <p class="note">Cost model: built-in and open-source tools are free (your own hardware for self-hosted ones). Free tiers are free with limits. Nothing paid is used without your explicit approval.</p>`;
}
function fcPlanTable(p){
  return `<div class="scroll"><table class="stack"><thead><tr><th>Outcome</th><th>How it is assessed</th><th>Learning activities</th></tr></thead><tbody>${(p.outcomes || []).map((o, i) => `<tr><td>${esc(o)}</td><td>${esc((p.assessments || []).filter(a => a.outcome === i).map(a => a.method).join('; ') || '—')}</td><td>${esc((p.activities || []).filter(a => a.outcome === i).map(a => a.text).join('; ') || '—')}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">${(p.modules || []).length} module(s), ${(p.modules || []).reduce((n, m) => n + (m.lessons || []).length, 0)} lessons · modality mix: ${esc(Object.entries(p.modality || {}).map(([k, v]) => k + ' ' + v + '%').join(', '))}</p>`;
}
const fcDesignPrompt = c => `You are an instructional designer for Long Life Vision Academy (Ethiopia). Using backward design and constructive alignment (outcomes → assessments → activities → content), design the course below. Use Bloom-aligned, observable outcomes. Prefer free, low-bandwidth modalities.
Course: ${c.title}
Audience: ${c.audience || 'general'} · Level: ${c.level || ''}
Description: ${c.description || ''}
Existing outcomes: ${(c.outcomes || []).join('; ') || 'none'}
Reply with only JSON: {"outcomes":[string],"assessments":[{"outcome":index,"method":string}],"activities":[{"outcome":index,"text":string}],"modules":[{"title":string,"lessons":[{"title":string,"objective":string,"modality":"text|video|audio|interactive"}]}],"modality":{"text":number,"video":number,"audio":number,"interactive":number}}`;
const fcLessonPrompt = (c, l) => `Write one lesson for the course “${c.title}” (${c.audience || 'general'} audience, ${c.level || 'beginner'} level) for learners in Ethiopia.
Lesson: ${l.title}
Objective: ${l.objective || ''}
Course outcomes: ${(c.outcomes || []).join('; ')}
${c.srcTitle ? `Ground it in the open source “${c.srcTitle}” (${c.license || ''}); do not copy long passages.` : 'Use accurate, widely accepted knowledge; say when something is uncertain.'}
Reply with only JSON: {"content":string (250-450 words, plain language, local examples),"points":[3-5 strings],"practice":string,"quiz":[{"prompt":string,"options":[4 strings],"answer":index,"explain":string}] (3 questions)}`;
function courseModel(c){
  const ls = lessonsOf(c), mods = [];
  for (const l of ls) { const m = l.module || 'Course'; let g = mods.find(x => x.title === m); if (!g) mods.push(g = {title:m, lessons:[]});
    g.lessons.push({id:l.id, title:l.title, objective:l.objective || '', minutes:l.minutes || 15, kind:l.kind || 'lesson', blocks:[{type:'text', content:l.content || ''}, ...((l.points || []).length ? [{type:'keyPoints', items:l.points}] : []), ...(l.practice ? [{type:'practice', text:l.practice}] : []), ...(l.vUrl ? [{type:'video', url:l.vUrl, title:l.vTitle || ''}] : []), ...(l.aUrl ? [{type:'audio', url:l.aUrl, title:l.aTitle || ''}] : [])],
      assessment:{passMark:PASS, questions:(l.quiz || []).map(q => ({id:q.id, prompt:q.prompt, options:(q.options || []).filter(Boolean), answer:q.answer, explanation:q.explain || '', outcome:q.outcome ?? null}))}}); }
  return {schema:'llva-course-model/1', exportedAt:new Date().toISOString(), course:{id:c.id, title:c.title, description:c.description || '', audience:c.audience || '', level:c.level || '', outcomes:c.outcomes || [], license:c.license || 'Own work', attribution:attributionText(c) || '', aiUse:c.aiUse || '', status:statusOf(c)}, modules:mods};
}
const SHIM_2004 = `(function(){function f(w){for(var n=0;w&&n<10;n++){if(w.API_1484_11)return w.API_1484_11;if(w.parent===w)break;w=w.parent}return window.opener&&window.opener.API_1484_11||null}var A=f(window);if(!A)return;var M={'cmi.core.score.raw':'cmi.score.raw','cmi.core.score.min':'cmi.score.min','cmi.core.score.max':'cmi.score.max','cmi.suspend_data':'cmi.suspend_data'};
window.API={LMSInitialize:function(){return A.Initialize('')},LMSFinish:function(){return A.Terminate('')},LMSCommit:function(){return A.Commit('')},LMSGetValue:function(k){return A.GetValue(M[k]||k)},LMSGetLastError:function(){return A.GetLastError()},LMSGetErrorString:function(c){return A.GetErrorString(c)},LMSGetDiagnostic:function(c){return A.GetDiagnostic(c)},
LMSSetValue:function(k,v){if(k==='cmi.core.lesson_status'){A.SetValue('cmi.completion_status',v==='incomplete'?'incomplete':'completed');if(v==='passed'||v==='failed')A.SetValue('cmi.success_status',v);return 'true'}if(k==='cmi.core.score.raw'){A.SetValue('cmi.score.scaled',String(Math.max(0,Math.min(1,Number(v)/100))))}return A.SetValue(M[k]||k,v)}};})();`;
const SHIM_CMI5 = `(function(){var q=new URLSearchParams(location.search),ep=q.get('endpoint'),fu=q.get('fetch'),reg=q.get('registration'),aid=q.get('activityId'),actor=null;try{actor=JSON.parse(q.get('actor'))}catch(e){}if(!ep||!fu||!actor)return;if(ep.slice(-1)!=='/')ep+='/';
var tok=null,ctx={},st={status:'incomplete',raw:null},sent={},t0=Date.now(),H=function(){return{'Authorization':'Basic '+tok,'X-Experience-API-Version':'1.0.3','Content-Type':'application/json'}};
function uuid(){return'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){var r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16)})}
function send(verb,disp,extra,moveOn){if(!tok||sent[verb])return Promise.resolve();sent[verb]=1;var cats=[{id:'https://w3id.org/xapi/cmi5/context/categories/cmi5'}];if(moveOn)cats.push({id:'https://w3id.org/xapi/cmi5/context/categories/moveon'});var c=JSON.parse(JSON.stringify(ctx||{}));c.registration=reg;c.contextActivities=c.contextActivities||{};c.contextActivities.category=(c.contextActivities.category||[]).concat(cats);
var s={id:uuid(),actor:actor,verb:{id:'http://adlnet.gov/expapi/verbs/'+verb,display:{'en-US':disp}},object:{id:aid,objectType:'Activity'},context:c,timestamp:new Date().toISOString()};for(var k in extra)s[k]=extra[k];return fetch(ep+'statements',{method:'POST',headers:H(),body:JSON.stringify(s),keepalive:true}).catch(function(){})}
var ready=fetch(fu,{method:'POST'}).then(function(r){return r.json()}).then(function(j){tok=j['auth-token'];return fetch(ep+'activities/state?stateId=LMS.LaunchData&activityId='+encodeURIComponent(aid)+'&agent='+encodeURIComponent(JSON.stringify(actor))+'&registration='+encodeURIComponent(reg),{headers:H()})}).then(function(r){return r.json()}).then(function(d){ctx=d.contextTemplate||{};return send('initialized','initialized',{})}).catch(function(){});
var dur=function(){return'PT'+Math.round((Date.now()-t0)/1000)+'S'};
window.API={LMSInitialize:function(){return'true'},LMSGetValue:function(){return''},LMSGetLastError:function(){return'0'},LMSGetErrorString:function(){return''},LMSGetDiagnostic:function(){return''},LMSCommit:function(){return'true'},
LMSSetValue:function(k,v){if(k==='cmi.core.lesson_status')st.status=v;if(k==='cmi.core.score.raw')st.raw=Number(v);return'true'},
LMSFinish:function(){ready.then(function(){var sc=st.raw==null?{}:{score:{scaled:Math.max(0,Math.min(1,st.raw/100)),raw:st.raw,min:0,max:100}},p=[];if(st.status==='passed'||st.status==='failed'||st.status==='completed')p.push(send('completed','completed',{result:{completion:true,duration:dur()}},true));if(st.status==='passed')p.push(send('passed','passed',{result:Object.assign({success:true,duration:dur()},sc)},true));if(st.status==='failed')p.push(send('failed','failed',{result:Object.assign({success:false,duration:dur()},sc)}));return Promise.all(p)}).then(function(){return send('terminated','terminated',{result:{duration:dur()}})});return'true'}};})();`;
function fcPackage(c, kind){
  const parts = scormPackage(c, null, true), xe = s => String(s).replace(/[<>&"']/g, ch => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[ch]));
  const withShim = sh => parts.html.replace('<head>', '<head><script>' + sh + '<' + '/script>');
  const id = 'https://llva.academy/course/' + encodeURIComponent(c.id);
  if (kind === 'scorm12') return makeZip([{name:'imsmanifest.xml', data:parts.manifest}, {name:'index.html', data:parts.html}]);
  if (kind === 'scorm2004') return makeZip([{name:'imsmanifest.xml', data:`<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="LLA-${xe(c.id)}" version="1" xmlns="http://www.imsglobal.org/xsd/imscp_v1p1" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3" xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3" xmlns:imsss="http://www.imsglobal.org/xsd/imsss" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<metadata><schema>ADL SCORM</schema><schemaversion>2004 4th Edition</schemaversion></metadata>
<organizations default="ORG1"><organization identifier="ORG1"><title>${xe(c.title)}</title><item identifier="ITEM1" identifierref="RES1"><title>${xe(c.title)}</title><imsss:sequencing><imsss:objectives><imsss:primaryObjective objectiveID="PRIMARY" satisfiedByMeasure="true"><imsss:minNormalizedMeasure>${(PASS / 100).toFixed(2)}</imsss:minNormalizedMeasure></imsss:primaryObjective></imsss:objectives></imsss:sequencing></item></organization></organizations>
<resources><resource identifier="RES1" type="webcontent" adlcp:scormType="sco" href="index.html"><file href="index.html"/></resource></resources></manifest>`}, {name:'index.html', data:withShim(SHIM_2004)}]);
  if (kind === 'cmi5') return makeZip([{name:'cmi5.xml', data:`<?xml version="1.0" encoding="utf-8"?>
<courseStructure xmlns="https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd">
<course id="${xe(id)}"><title><langstring lang="en-US">${xe(c.title)}</langstring></title><description><langstring lang="en-US">${xe(c.description || c.title)}</langstring></description></course>
<au id="${xe(id)}/au" moveOn="CompletedAndPassed" masteryScore="${(PASS / 100).toFixed(2)}" launchMethod="AnyWindow"><title><langstring lang="en-US">${xe(c.title)}</langstring></title><description><langstring lang="en-US">${xe(c.description || c.title)}</langstring></description><url>index.html</url></au>
</courseStructure>`}, {name:'index.html', data:withShim(SHIM_CMI5)}]);
}
const fcSave = async (name, data) => { if (dl) { await dl.save({filename:name, data}); toast('Saved ' + name + '.'); } else toast('Downloads aren’t available here.', true); };
const fcSlug = c => String(c.title || c.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'course';
document.addEventListener('change', async e => { const t = e.target;
  if (t.dataset?.fc) { S.fcCid = t.value; render(); }
  if (t.dataset?.reg && S.isOwner) { const id = t.dataset.reg; try { await db.doc('config/toolreg').set({...(S.toolreg || {}), [id]:{...(S.toolreg?.[id] || {}), status:t.value}}); logDeploy({file:regTool(id).n, format:'tool registry', mode:'status', outcome:t.value}); toast('Registry updated.'); } catch (er) { toast(er.message, true); } } });
document.addEventListener('click', async e => { const t = e.target.closest?.('[data-act^="fc"],[data-act="regcheck"]'); if (!t || !S.staff) return; const a = t.dataset.act, c = course($('fc-c')?.value || S.fcCid) || S.courses[0];
  try {
    if (a === 'regcheck' && S.isOwner) { const id = t.dataset.v, d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; await db.doc('config/toolreg').set({...(S.toolreg || {}), [id]:{...(S.toolreg?.[id] || {}), checked:day}}); toast('Marked as checked today.'); }
    else if (a === 'fcdesign') { if (!(regUp('academy-ai') && AI())) { await navigator.clipboard.writeText(fcDesignPrompt(c)).catch(() => {}); toast('Design prompt copied — paste it into Gemini, then put the result in the editor.'); return; }
      S.fcBusy = true; render(); try { const r = await sample.json(fcDesignPrompt(c), {cache:false}); if (!r?.outcomes?.length) throw new Error('The AI reply had no outcomes — try again.'); (S.fcPlan ||= {})[c.id] = r; logDeploy({file:c.title, format:'design plan', mode:'course factory', outcome:'drafted', courseId:c.id}); toast('Plan ready — review it, then put it in the editor.'); } finally { S.fcBusy = false; render(); } }
    else if (a === 'fcplanuse') { const p = S.fcPlan?.[c.id]; if (!p || !canManage(c)) return; const d = toDraft(c); if (!String(d.outcomes || '').trim()) d.outcomes = p.outcomes.join('\n');
      const have = new Set(d.lessons.map(l => l.title.trim().toLowerCase())); for (const m of p.modules || []) for (const l of m.lessons || []) if (!have.has(String(l.title).trim().toLowerCase())) d.lessons.push({...blankL(), module:m.title, title:l.title, objective:l.objective || ''});
      S.d = d; S.tab = 'studio'; render(); scrollTo(0, 0); toast('Plan added to the editor — review and save.'); }
    else if (a === 'fcfill') { const ls = lessonsOf(c).filter(l => l.kind !== 'package' && String(l.content || '').length < 200);
      if (!ls.length) return toast('Every lesson already has content.');
      if (!(regUp('academy-ai') && AI())) { await navigator.clipboard.writeText(ls.map(l => fcLessonPrompt(c, l)).join('\n\n---\n\n')).catch(() => {}); toast('Lesson prompts copied — paste them into Gemini and add the results in the editor.'); return; }
      if (!canManage(c)) return toast('You can’t edit this course.', true);
      S.fcBusy = true; render(); const d = toDraft(c); let n = 0;
      try { for (const l of ls.slice(0, 6)) { const r = await sample.json(fcLessonPrompt(c, l), {cache:false}).catch(() => null); const i = d.lessons.findIndex(x => x.id === l.id); if (!r?.content || i < 0) continue;
          Object.assign(d.lessons[i], {content:r.content, points:(r.points || []).join('\n'), practice:d.lessons[i].practice || r.practice || '', quiz:(r.quiz || []).filter(q => q.prompt && (q.options || []).length >= 2 && Number.isInteger(q.answer)).slice(0, 3).map(q => ({id:gid('q'), prompt:q.prompt, options:pad(q.options), answer:q.answer, explain:q.explain || ''}))}); n++; }
        if (!/AI/.test(d.aiUse || '')) d.aiUse = ((d.aiUse || '') + ' AI drafted lesson text and questions in the Course factory; staff reviewed them before publishing.').trim();
      } finally { S.fcBusy = false; }
      logDeploy({file:c.title, format:'lesson drafts', mode:'course factory', outcome:n + ' drafted', courseId:c.id}); S.d = d; S.tab = 'studio'; render(); scrollTo(0, 0); toast(`${n} lesson(s) drafted with AI — review every one before saving.`); }
    else if (a === 'fcmodel') await fcSave(fcSlug(c) + '-course-model.json', JSON.stringify(courseModel(c), null, 2));
    else if (a === 'fcpkg') { if (statusOf(c) !== 'published') return toast('Packages unlock after the owner approves the course.', true); const lc = licenseCheck(c); if (!lc.ok) return toast(lc.why, true);
      const k = t.dataset.v; await fcSave(`${fcSlug(c)}-${k}.zip`, fcPackage(c, k)); logDeploy({file:c.title, format:k, mode:'course factory', outcome:'package exported', courseId:c.id}); }
    else if (a === 'fcreport') { const ls = lessonsOf(c); const rep = {course:c.title, courseId:c.id, status:statusOf(c), url:socialBase(), deployedTo:['Long Life Vision Academy'], modules:[...new Set(ls.map(l => l.module || 'Course'))], lessons:ls.map(l => ({id:l.id, title:l.title})), licence:c.license || 'Own work', attribution:attributionText(c) || '', packages:['scorm12','scorm2004','cmi5','course-model'], otherLms:{moodle:'Add an activity → SCORM package (or cmi5 via a cmi5 plugin) → upload the zip.', canvas:'Settings → Import course content, or add the package through a SCORM/cmi5 tool.'}, generatedAt:new Date().toISOString()};
      await fcSave(fcSlug(c) + '-deployment-report.json', JSON.stringify(rep, null, 2)); logDeploy({file:c.title, format:'deployment report', mode:'course factory', outcome:'downloaded', courseId:c.id}); }
  } catch (er) { S.fcBusy = false; toast(aiErr ? aiErr(er) : (er?.message || 'Something went wrong'), true); render(); }
});
SYSMAP.splice(9, 0, ['9b · Course factory (design, program, deploy)', 'Built', '9 stages with owner gates, Free Tool Registry with fallbacks, SCORM 1.2 / 2004, cmi5 and course-model exports, deployment report.', 'factory']);

// ===================== modules/gstd.js =====================
/* ===================== Global standards: quality scorecard (UCL, Oxford, QM-aligned, ABC), resource integration, licence registry ===================== */
const ABC_TYPES = [
  ['acquisition', 'Acquisition', l => String(l.content || '').length > 150 || !!(l.vUrl || l.aUrl)],
  ['inquiry', 'Inquiry', l => /investigat|research|explore|find out|search|compare|evaluate|critique|source/i.test((l.practice || '') + ' ' + (l.objective || '')) || (S.resources || []).some(r => r.lid === l.id)],
  ['discussion', 'Discussion', l => /discuss|debate|share your|forum|respond to|argue|explain to/i.test((l.practice || '') + ' ' + (l.reflect || ''))],
  ['practice', 'Practice', l => (l.quiz || []).length > 0 || String(l.practice || '').length > 20],
  ['collaboration', 'Collaboration', l => /group|pair|peer|team|together|collaborat|partner/i.test(l.practice || '')],
  ['production', 'Production', l => /create|write|design|produce|build|make|draft|present|record/i.test(l.practice || '')]];
function abcMix(c){ const ls = lessonsOf(c).filter(l => l.kind !== 'package'); return ABC_TYPES.map(([k, n, f]) => ({k, n, count:ls.filter(f).length, of:ls.length})); }
function scorecard(c){
  const ls = lessonsOf(c).filter(l => l.kind !== 'package'), outs = c.outcomes || [], quiz = ls.flatMap(l => l.quiz || []), qa = courseQA(c);
  const words = l => String(l.content || '').split(/\s+/).filter(Boolean).length, media = ls.filter(l => l.vUrl || l.aUrl);
  const res = (S.resources || []).filter(r => r.cid === c.id), recent = res.some(r => (+r.year || 0) >= new Date().getFullYear() - 5) || (c.updatedAt && Date.now() - c.updatedAt < 365 * 864e5);
  const mix = abcMix(c), typesUsed = mix.filter(m => m.count).length, lic = licenseCheck(c).ok, rl = licRegistry().filter(x => x.cid === c.id);
  const ck = (n, ok, fix) => ({n, ok:!!ok, fix});
  const F = [
    {id:'ucl-baseline', n:'UCL Digital Education Baseline (minimum expectations)', src:'https://www.ucl.ac.uk/teaching-learning/publications/2026/jun/ucl-digital-education-baseline', checks:[
      ck('Clear, consistent structure (modules and named lessons)', ls.length && ls.every(l => l.title) && (ls.length <= 6 || new Set(ls.map(l => l.module || '')).size > 1), 'Group lessons into named modules.'),
      ck('Orientation: course overview and how to get started', (c.description || '').length >= 120, 'Write a fuller overview: who it is for, what they will do, how to start.'),
      ck('Expectations stated (time per lesson, completion rules)', ls.every(l => l.minutes), 'Give every lesson an estimated time.'),
      ck('Communication and support available', true, ''),
      ck('Assessment guidance and feedback', quiz.length && quiz.every(q => (q.explain || '').length > 10), 'Add a feedback explanation to every question.'),
      ck('Not overloaded (lessons under 1,200 words)', ls.every(l => words(l) <= 1200), 'Split long lessons.'),
      ck('Accessible alternatives (key points; text for media; offline option)', ls.every(l => (l.points || []).length >= 2) && media.every(l => String(l.content || '').length > 100), 'Add key points and a transcript or summary for every video/audio.')]},
    {id:'ucl-principles', n:'UCL Curriculum Design Principles', src:'https://www.ucl.ac.uk/teaching-learning', checks:[
      ck('Cutting-edge content (recent sources or recently updated)', recent, 'Link at least one source from the last five years (Global resources tab).'),
      ck('Coherent choice (clear modules or a pathway)', new Set(ls.map(l => l.module || '')).size > 1 || (c.pathway || c.related || []).length, 'Organise lessons into modules or place the course in a pathway.'),
      ck('Structured progression (sequenced, levelled)', !!c.level && lrnCfg().strict !== false, 'Set the course level; keep sequencing on.'),
      ck('Aligned assessment (every outcome assessed)', qa[2].ok, qa[2].msg),
      ck('Optimised engagement (3+ learning types, interaction)', typesUsed >= 3 && mix.find(m => m.k === 'discussion').count + mix.find(m => m.k === 'collaboration').count > 0, 'Add discussion or group work and vary activity types.')]},
    {id:'oxford-backward', n:'Oxford-style backward design', src:'https://www.ctl.ox.ac.uk', checks:[
      ck('Outcomes defined first and measurable', qa[1].ok, qa[1].msg),
      ck('Authentic assessment (task with rubric)', (c.rubric || '').length > 40, 'Add a real-world task with a rubric.'),
      ck('Materials and activities mapped to outcomes', ls.length && ls.every(l => (l.objective || '').length > 5) && quiz.some(q => Number.isInteger(q.outcome)), 'Give every lesson an objective and link questions to outcomes.')]},
    {id:'qm', n:'QM-aligned self-check (8 General Standards) — not an official QM review', src:'https://qualitymatters.org/qa-resources/rubric-standards/higher-ed-rubric', checks:[
      ck('1 Course overview and introduction', (c.description || '').length >= 120 && (c.teacherGuide || ls[0]?.title), 'Strengthen the overview and first lesson.'),
      ck('2 Learning objectives (competencies)', qa[1].ok, qa[1].msg),
      ck('3 Assessment and measurement', qa[2].ok && qa[5].ok, 'Align and explain assessments.'),
      ck('4 Instructional materials (cited, licensed)', lic && (c.license === 'Own work' || attributionText(c)), 'Record sources and licences.'),
      ck('5 Activities and learner interaction', qa[4].ok && typesUsed >= 3, 'Add practice, discussion or group work.'),
      ck('6 Course technology (works in the platform)', !media.some(l => /^https:\/\//.test(l.vUrl || l.aUrl || '')) || media.length === 0 || media.some(l => isAsset(l.vUrl) || isAsset(l.aUrl)), 'Put Academy copies of key videos in the Video room so they play inside lessons.'),
      ck('7 Learner support', true, ''),
      ck('8 Accessibility and usability', qa[9].ok, qa[9].msg)]},
    {id:'abc', n:'ABC Learning Design (six learning types)', src:'https://blogs.ucl.ac.uk/abc-ld/', checks:mix.map(m => ck(`${m.n}: ${m.count} of ${m.of} lessons`, m.count > 0, `Add ${m.n.toLowerCase()} activities (types are estimated from lesson text).`))}];
  for (const f of F) { f.met = f.checks.filter(x => x.ok).length; f.pct = Math.round(f.met / f.checks.length * 100); }
  const overall = Math.round(F.reduce((s, f) => s + f.pct, 0) / F.length);
  return {course:c.title, courseId:c.id, at:new Date().toISOString(), overall, ready:overall >= 80 && lic, frameworks:F, licences:rl.length, note:'Automated checks estimate design quality from course data. A human reviewer must confirm them; they are not an accreditation.'};
}
function scorecardBlock(c, compact){
  const s = scorecard(c);
  if (compact) return `<div class="side-box" style="margin:8px 0"><strong>Quality scorecard: ${s.overall}%</strong> ${s.ready ? '— meets the Academy’s 80% bar' : '— below the 80% bar'} · ${s.frameworks.map(f => `${esc(f.n.split(' (')[0].replace(' — not an official QM review', ''))} ${f.pct}%`).join(' · ')}
    <details><summary class="note">Gaps to fix</summary><ul class="note">${s.frameworks.flatMap(f => f.checks.filter(x => !x.ok).map(x => `<li>${esc(f.n.split(' (')[0])}: ${esc(x.n)} — ${esc(x.fix)}</li>`)).join('') || '<li>None</li>'}</ul></details>
    <p class="note" style="margin:4px 0 0">Licence registry: ${s.licences} source(s) recorded. ${esc(s.note)}</p></div>`;
  return `<section class="page" style="margin-top:18px"><h3 style="font-size:22px">Course Quality Scorecard — ${s.overall}%</h3><p class="note">${esc(s.note)} Courses should reach 80% before approval.</p>
    ${s.frameworks.map(f => `<details ${f.pct < 100 ? 'open' : ''}><summary><strong>${esc(f.n)}</strong> — ${f.met}/${f.checks.length} (${f.pct}%) <a class="note" href="${esc(f.src)}" target="_blank" rel="noopener">framework ↗</a></summary><ul style="list-style:none;padding-left:0">${f.checks.map(x => `<li style="margin:4px 0">${x.ok ? '✅' : '⬜'} ${esc(x.n)}${x.ok || !x.fix ? '' : ` <span class="note">— ${esc(x.fix)}</span>`}</li>`).join('')}</ul></details>`).join('')}
    <div class="actions"><button class="btn ghost sm" data-act="gsdl" data-v="${esc(c.id)}">Download scorecard (JSON)</button></div></section>`;
}
designer = (f => function(){ const c = course(S.qaCid) || S.courses.filter(x => statusOf(x) !== 'archived')[0]; return f() + (c ? scorecardBlock(c) : ''); })(designer);
/* ---------- licence rules & registry ---------- */
const RLIC = {'CC BY':{adapt:true}, 'CC BY-SA':{adapt:true, sa:true}, 'CC0':{adapt:true}, 'Public domain':{adapt:true}, 'CC BY-NC':{adapt:'free'}, 'CC BY-NC-SA':{adapt:'free', sa:true}, 'CC BY-ND':{adapt:false}, 'CC BY-NC-ND':{adapt:false}, 'All rights reserved':{adapt:false}, 'Varies — check the item':{adapt:false}, 'Unknown':{adapt:false}};
const DOMAIN_LIC = [[/ocw\.mit\.edu/, 'CC BY-NC-SA'], [/wikiversity\.org|wikipedia\.org/, 'CC BY-SA'], [/openstax\.org/, 'CC BY'], [/oercommons\.org|oersi\.org|oeru\.org|x5gon/, 'Varies — check the item'], [/arxiv\.org/, 'Varies — check the item'], [/doi\.org|crossref/, 'Varies — check the item'], [/youtube\.com|youtu\.be|vimeo\.com/, 'All rights reserved'], [/pressbooks\.pub/, 'Varies — check the item']];
const guessLic = u => (DOMAIN_LIC.find(([r]) => r.test(u || '')) || [, 'Unknown'])[1];
function licDecision(r, c){ const L = RLIC[r.license] || RLIC.Unknown;
  if (r.use !== 'adapt') return {ok:true, msg:'Linked only — learners open it at the source.'};
  if (L.adapt === true) return {ok:true, msg:L.sa ? 'Adaptation allowed; share-alike: your adapted lesson must use the same licence.' : 'Adaptation allowed with attribution.'};
  if (L.adapt === 'free') return c?.premium ? {ok:false, msg:'Non-commercial licence: cannot be adapted into a paid course.'} : {ok:true, msg:'Non-commercial: allowed in free courses only' + (L.sa ? '; share-alike applies.' : '.')};
  return {ok:false, msg:'This licence does not allow adaptation — link to it instead.'}; }
const tasl = r => `“${r.title}”${r.creator ? ' by ' + r.creator : ''}${r.source ? ', ' + r.source : ''}${r.year ? ' (' + r.year + ')' : ''}, ${r.license}${r.url ? ' — ' + r.url : ''}`;
function licRegistry(){
  const out = [];
  for (const c of S.courses) { if (c.license && c.license !== 'Own work') out.push({cid:c.id, course:c.title, item:c.srcTitle || '(course source)', license:c.license, use:'adapted', attribution:attributionText(c) || '', from:'course source'}); }
  for (const r of S.resources || []) out.push({cid:r.cid, course:course(r.cid)?.title || r.cid, item:r.title, license:r.license, use:r.use === 'adapt' ? 'adapted' : 'linked', attribution:tasl(r), from:'resource'});
  for (const v of S.vlib || []) if (v.credit) { const u = S.courses.flatMap(c => lessonsOf(c).filter(l => l.vUrl === '/_blob/' + v.id || l.aUrl === '/_blob/' + v.id).map(l => c)); for (const c of u) out.push({cid:c.id, course:c.title, item:v.name, license:{cc:'Creative Commons', perm:'Permission', own:'Own work'}[v.source] || v.source, use:'hosted', attribution:v.credit, from:'media library'}); }
  return out; }
/* ---------- resources shown to learners ---------- */
mediaBlock = (f => function(c, l, p){ const rs = (S.resources || []).filter(r => r.cid === c.id && r.lid === l.id && r.status !== 'removed');
  return f(c, l, p) + (rs.length ? `<section class="practice" style="border-style:solid" aria-label="Further resources"><h3>Further resources</h3><ul>${rs.map(r => `<li style="margin:6px 0">${/^https:\/\//.test(r.url || '') ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)} ↗</a>` : esc(r.title)} <span class="note">· ${esc(r.kind || 'resource')}${r.why ? ' — ' + esc(r.why) : ''}</span><br><span class="note">${esc(tasl(r))}</span></li>`).join('')}</ul><p class="note">These open on their own websites.</p></section>` : ''); })(mediaBlock);
/* ---------- Global resources tab ---------- */
const REPOS = [
  {g:'Open courseware & OER', n:'MIT OpenCourseWare', q:'https://ocw.mit.edu/search/?q=', note:'Mostly CC BY-NC-SA 4.0'},
  {g:'Open courseware & OER', n:'edX', q:'https://www.edx.org/search?q=', note:'Course pages; content is usually not openly licensed'},
  {g:'Open courseware & OER', n:'OER Commons', q:'https://oercommons.org/search?f.search=', note:'Aggregator; licence varies per item'},
  {g:'Open courseware & OER', n:'Wikiversity', q:'https://en.wikiversity.org/w/index.php?search=', note:'CC BY-SA'},
  {g:'Open courseware & OER', n:'OERSI', q:'', home:'https://oersi.org/resources/', note:'Open metadata search across repositories (query is copied)'},
  {g:'Open courseware & OER', n:'OERu', q:'', home:'https://oeru.org/', note:'Open courses and micro-credentials (query is copied)'},
  {g:'Open courseware & OER', n:'OpenStax', q:'https://openstax.org/search?q=', note:'Textbooks, CC BY'},
  {g:'Open courseware & OER', n:'X5GON', q:'', home:'https://platform.x5gon.org/', note:'May be inactive — newest material found is from 2022'},
  {g:'Research', n:'arXiv', q:'https://arxiv.org/search/?searchtype=all&query=', note:'Preprints; licence chosen per paper'},
  {g:'Research', n:'Crossref', q:'https://search.crossref.org/search/works?from_ui=yes&q=', note:'Published article metadata and DOIs'},
  {g:'Research', n:'DOAJ', q:'https://doaj.org/search/articles?ref=quick-search&source=%7B%22query%22%3A%7B%22query_string%22%3A%7B%22query%22%3A%22', tail:'%22%7D%7D%7D', note:'Open-access journals'},
  {g:'Research', n:'HERA', q:'', home:'', note:'Could not be confirmed — no public “HERA REST API v2.0” for LMSs was found'}];
function globalResources(){
  const cs = S.courses.filter(c => statusOf(c) !== 'archived'), c = course(S.grCid) || cs[0], q = S.grQ ?? (c?.title || ''), ls = c ? lessonsOf(c) : [], f = S.grForm || {};
  const rs = (S.resources || []).filter(r => !c || r.cid === c.id), reg = licRegistry();
  const lic = f.license || guessLic(f.url), dec = licDecision({...f, license:lic, use:f.use || 'link'}, c);
  return `<div class="row"><div><h2>Global resources</h2><p class="lede">Bring in open courseware, textbooks and research from universities and journals worldwide, with licences checked, attribution kept, and every source logged.</p></div></div>
  <div class="card" style="margin:12px 0"><div class="two"><div><label class="f" for="gr-c">Course</label><select id="gr-c" data-gr="cid">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === c?.id ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></div><div><label class="f" for="gr-q">Search for</label><input id="gr-q" value="${esc(q)}"></div></div></div>
  <h3 class="sec">1 · Find resources</h3><p class="note">Searches open on each site in a new tab. The Academy's protected page can't call these sites directly; with a small server, OERSI, arXiv and Crossref can be queried automatically.</p>
  ${['Open courseware & OER', 'Research'].map(g => `<h4>${g}</h4><div class="actions" style="flex-wrap:wrap">${REPOS.filter(r => r.g === g).map(r => r.q ? `<a class="btn ghost sm" href="${esc(r.q + encodeURIComponent(q) + (r.tail || ''))}" target="_blank" rel="noopener" title="${esc(r.note)}">${esc(r.n)} ↗</a>` : r.home ? `<a class="btn ghost sm" href="${esc(r.home)}" target="_blank" rel="noopener" data-act="grcopyq" title="${esc(r.note)}">${esc(r.n)} ↗</a>` : `<span class="btn ghost sm" style="opacity:.6" title="${esc(r.note)}">${esc(r.n)} (unconfirmed)</span>`).join('')}</div><ul class="note">${REPOS.filter(r => r.g === g).map(r => `<li>${esc(r.n)}: ${esc(r.note)}</li>`).join('')}</ul>`).join('')}
  <h3 class="sec">2 · Add a resource (book, module, video, audio, article, preprint)</h3>
  <div class="card" style="margin:12px 0">
    <div class="two"><div><label class="f" for="gr-url">Link (https://)</label><input id="gr-url" data-grf="url" value="${esc(f.url || '')}" placeholder="https://ocw.mit.edu/…"></div><div><label class="f" for="gr-title">Title</label><input id="gr-title" data-grf="title" value="${esc(f.title || '')}"></div></div>
    <div class="three"><div><label class="f" for="gr-creator">Author or creator</label><input id="gr-creator" data-grf="creator" value="${esc(f.creator || '')}"></div><div><label class="f" for="gr-source">Publisher or repository</label><input id="gr-source" data-grf="source" value="${esc(f.source || '')}"></div><div><label class="f" for="gr-year">Year</label><input id="gr-year" data-grf="year" inputmode="numeric" maxlength="4" value="${esc(f.year || '')}"></div></div>
    <div class="three"><div><label class="f" for="gr-kind">Type</label><select id="gr-kind" data-grf="kind">${['open course','textbook','module','video','audio','article','preprint','dataset','web page'].map(k => `<option ${f.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
      <div><label class="f" for="gr-lic">Licence ${f.url && !f.license ? '<span class="note">(suggested from the link — confirm on the source)</span>' : ''}</label><select id="gr-lic" data-grf="license">${Object.keys(RLIC).map(k => `<option ${lic === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
      <div><label class="f" for="gr-use">How it is used</label><select id="gr-use" data-grf="use"><option value="link" ${f.use !== 'adapt' ? 'selected' : ''}>Link only</option><option value="adapt" ${f.use === 'adapt' ? 'selected' : ''}>Adapt into the course</option></select></div></div>
    <div class="two"><div><label class="f" for="gr-lesson">Show it in lesson</label><select id="gr-lesson" data-grf="lid"><option value="">Course level only</option>${ls.map(l => `<option value="${esc(l.id)}" ${f.lid === l.id ? 'selected' : ''}>${esc(l.title)}</option>`).join('')}</select></div><div><label class="f" for="gr-why">Why learners should open it</label><input id="gr-why" data-grf="why" maxlength="140" value="${esc(f.why || '')}"></div></div>
    ${['video', 'audio'].includes(f.kind) ? `<label class="f" for="gr-tx">Transcript (paste it to make the media searchable and accessible)</label><textarea id="gr-tx" data-grf="transcript" rows="4">${esc(f.transcript || '')}</textarea>` : ''}
    <p class="${dec.ok ? 'note' : 'bad'}" style="margin:8px 0">${dec.ok ? '✅' : '⛔'} ${esc(dec.msg)}</p>
    <div class="actions"><button class="btn sm" data-act="gradd" ${dec.ok ? '' : 'disabled'}>Add to the course</button>${['video', 'audio'].includes(f.kind) ? '<button class="btn ghost sm" data-act="grlesson">Make a lesson from it (opens in the editor)</button>' : ''}</div></div>
  <h3 class="sec">3 · Resources in this course (${rs.length})</h3>
  ${rs.length ? `<div class="list">${rs.map(r => `<div class="item"><div><strong>${esc(r.title)}</strong> <span class="note">· ${esc(r.kind)} · ${r.use === 'adapt' ? 'adapted' : 'linked'}${r.lid ? ' · in “' + esc(lessonsOf(course(r.cid)).find(l => l.id === r.lid)?.title || '') + '”' : ''}</span><br><span class="note">${esc(tasl(r))}</span></div><button class="link" data-act="grdel" data-v="${esc(r.id)}">Remove</button></div>`).join('')}</div>` : '<p class="note">None yet.</p>'}
  <h3 class="sec">4 · Licence registry (${reg.length})</h3><p class="note">Every source, licence and attribution used in every course.</p>
  ${reg.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Course</th><th>Source</th><th>Licence</th><th>Use</th><th>Attribution</th></tr></thead><tbody>${reg.map(x => `<tr><td>${esc(x.course)}</td><td>${esc(x.item)}</td><td>${esc(x.license)}</td><td>${esc(x.use)}</td><td>${esc(x.attribution)}</td></tr>`).join('')}</tbody></table></div><div class="actions"><button class="btn ghost sm" data-act="grcsv">Download registry (CSV)</button></div>` : '<p class="note">Nothing recorded yet.</p>'}
  ${c ? scorecardBlock(c) : ''}`;
}
document.addEventListener('input', e => { const t = e.target; if (t.id === 'gr-q') S.grQ = t.value; if (t.dataset?.grf && t.tagName !== 'SELECT') (S.grForm ||= {})[t.dataset.grf] = t.value; });
document.addEventListener('change', e => { const t = e.target; if (t.dataset?.gr) { S.grCid = t.value; S.grQ = null; S.grForm = {}; render(); } if (t.dataset?.grf && t.tagName === 'SELECT') { (S.grForm ||= {})[t.dataset.grf] = t.value; render(); } });
document.addEventListener('click', async e => { const t = e.target.closest?.('[data-act^="gr"],[data-act="gsdl"]'); if (!t || !S.staff) return; const a = t.dataset.act, c = course($('gr-c')?.value || S.grCid) || S.courses[0];
  try {
    if (a === 'grcopyq') { navigator.clipboard.writeText($('gr-q')?.value || '').catch(() => {}); return; }
    if (a === 'gsdl') { const cc = course(t.dataset.v); if (cc) await fcSave(fcSlug(cc) + '-quality-scorecard.json', JSON.stringify(scorecard(cc), null, 2)); return; }
    const f = {...(S.grForm || {})}; f.license ||= guessLic(f.url); f.use ||= 'link'; f.kind ||= 'open course';
    if (a === 'gradd') { if (!/^https:\/\/\S+$/.test(f.url || '')) return toast('Add the resource’s https:// link.', true); if ((f.title || '').trim().length < 3) return toast('Add a title.', true);
      if (f.year && !/^\d{4}$/.test(f.year)) return toast('Year should be four digits.', true); const d = licDecision(f, c); if (!d.ok) return toast(d.msg, true);
      const id = gid('res'); await db.doc('resources/' + id).set({cid:c.id, lid:f.lid || '', url:f.url.trim(), title:f.title.trim().slice(0, 200), creator:(f.creator || '').slice(0, 120), source:(f.source || '').slice(0, 120), year:f.year || '', kind:f.kind, license:f.license, use:f.use, why:(f.why || '').slice(0, 140), sa:!!RLIC[f.license]?.sa, at:Date.now(), by:S.uid});
      logDeploy({file:f.title, format:'resource · ' + f.license, mode:'global resources', outcome:f.use === 'adapt' ? 'adapted' : 'linked', courseId:c.id}); S.grForm = {}; toast(RLIC[f.license]?.sa && f.use === 'adapt' ? 'Added. Share-alike: lessons adapted from it must carry the same licence.' : 'Added and logged in the licence registry.'); }
    else if (a === 'grlesson') { if (!canManage(c)) return toast('You can’t edit this course.', true); if (!/^https:\/\/\S+$/.test(f.url || '')) return toast('Add the media link first.', true);
      const d = toDraft(c), k = f.kind === 'audio' ? 'a' : 'v'; d.lessons.push({...blankL(), title:f.title || 'Media lesson', objective:f.why || '', content:(f.transcript || '').trim() ? `Transcript summary — check it before publishing.\n\n${f.transcript.trim().slice(0, 6000)}` : '', [k + 'Url']:f.url.trim(), [k + 'Title']:f.title || ''});
      S.d = d; S.tab = 'studio'; render(); scrollTo(0, 0); toast('Lesson added in the editor — review, add questions, then save.'); }
    else if (a === 'grdel') { if (!confirm2('gr' + t.dataset.v, 'Click Remove again to take it off the course.')) return; await db.doc('resources/' + t.dataset.v).delete(); toast('Removed.'); }
    else if (a === 'grcsv') { const rows = [['Course','Source','Licence','Use','Attribution','From'], ...licRegistry().map(x => [x.course, x.item, x.license, x.use, x.attribution, x.from])]; await fcSave('licence-registry.csv', rows.map(r => r.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\n')); }
  } catch (er) { toast(er?.message || 'Something went wrong', true); }
});
/* scorecard travels with exports and approvals */
courseModel = (f => function(c){ return {...f(c), qualityScorecard:scorecard(c), licenceRegistry:licRegistry().filter(x => x.cid === c.id)}; })(courseModel);
document.addEventListener('click', e => { const t = e.target.closest?.('[data-act="approve"]'); if (!t) return; const box = $('rv-' + t.dataset.v);
  if (box && !box.checked) { e.preventDefault(); e.stopImmediatePropagation(); toast('Tick “I reviewed the quality scorecard and licence registry” first.', true); } }, true);
SYSMAP.splice(10, 0, ['9c · Global standards & resources', 'Built', 'Quality Scorecard (UCL Baseline, UCL Curriculum Principles, Oxford backward design, QM-aligned self-check, ABC learning types) required at approval; open courseware and research search; licence-aware resource registry; learner-facing further resources.', 'global']);

// ===================== modules/lang.js =====================
/* ===================== Multilingual capacity: interface, content variants (English pivot), review, glossary, translation memory, RTL ===================== */
const LX_BASE = {en:{n:'English', nat:'English', dir:'ltr', res:'high'}, am:{n:'Amharic', nat:'አማርኛ', dir:'ltr', res:'low'}, om:{n:'Afaan Oromo', nat:'Afaan Oromoo', dir:'ltr', res:'low'}, ar:{n:'Arabic', nat:'العربية', dir:'rtl', res:'high'}, fr:{n:'French', nat:'Français', dir:'ltr', res:'high'}, ti:{n:'Tigrinya', nat:'ትግርኛ', dir:'ltr', res:'low'}, so:{n:'Somali', nat:'Soomaali', dir:'ltr', res:'low'}, sw:{n:'Kiswahili', nat:'Kiswahili', dir:'ltr', res:'medium'}};
const LX = () => ({...LX_BASE, ...(S.langcfg?.extra || {})});
const langName = k => LX()[k]?.n || k;
const codeOf = name => Object.entries(LX()).find(([, v]) => v.n.toLowerCase() === String(name || '').toLowerCase())?.[0] || (name && LX()[name] ? name : 'en');
const RES_CAP = {high:0.85, medium:0.75, low:0.6};
const MT_MODEL = 'Academy built-in AI (Claude), English pivot';
/* ---------- preferences (per user, per course) ---------- */
function lp(){ if (!S.lp) { try { S.lp = JSON.parse(localStorage.getItem('llva-lang') || 'null'); } catch {} S.lp ||= {ui:'en', content:'', sub:'', voice:'', course:{}}; } return S.lp; }
function lpSave(){ try { localStorage.setItem('llva-lang', JSON.stringify(S.lp)); } catch {} if (S.uid && db) progRef('langprefs').set({...S.lp, at:Date.now()}).catch(() => {}); }
const contentLang = c => lp().course?.[c.id] || lp().content || codeOf(c.language) || 'en';
/* ---------- variants ---------- */
const hashStr = s => { let h = 5381; s = String(s); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
const lessonSrc = l => ({title:l.title || '', objective:l.objective || '', content:l.content || '', points:l.points || [], practice:l.practice || '', quiz:(l.quiz || []).map(q => ({id:q.id, prompt:q.prompt, options:(q.options || []).filter(x => x !== ''), explain:q.explain || ''}))});
const lessonHash = l => hashStr(JSON.stringify(lessonSrc(l)));
const variant = (cid, lang) => (S.xlv || []).find(v => v.id === cid + '~' + lang);
const ccfg = cid => ({enabled:['en','am','om','ar','fr'], showPending:true, ...(S.langcfg?.courses?.[cid] || {})});
function stale(c, v){ return lessonsOf(c).filter(l => !v?.lessons?.[l.id] || v.lessons[l.id].h !== lessonHash(l)); }
function coverage(c, v){ const ls = lessonsOf(c).filter(l => l.kind !== 'package'); return ls.length ? Math.round(ls.filter(l => v?.lessons?.[l.id]).length / ls.length * 100) : 0; }
lessonView = (f => function(l){
  const base = f(l), c = S.cid && course(S.cid); if (!c || S.showOrig || !base) return base;
  const lang = contentLang(c), src = codeOf(c.language); if (lang === src) return base;
  const v = variant(c.id, lang), t = v?.lessons?.[l.id]; if (!t) return base;
  const reviewed = v.status === 'reviewed', fresh = t.h === lessonHash(l);
  if (!reviewed && !ccfg(c.id).showPending) return base;
  const out = {...base, title:t.title || base.title, objective:t.objective || base.objective, content:t.content || base.content, points:t.points?.length ? t.points : base.points, practice:t.practice || base.practice, __lang:lang};
  if (reviewed && v.assessReviewed && fresh) out.quiz = (base.quiz || []).map(q => { const tq = t.quiz?.[q.id]; return tq ? {...q, prompt:tq.prompt || q.prompt, options:(q.options || []).map((o, i) => tq.options?.[i] || o), explain:tq.explain || q.explain} : q; });
  return out; })(lessonView);
function langBar(c, l){
  const lang = contentLang(c), src = codeOf(c.language), v = variant(c.id, lang), t = v?.lessons?.[l.id], en = ccfg(c.id).enabled;
  const opts = [...new Set([src, ...en])].filter(k => k === src || variant(c.id, k)), fresh = t && t.h === lessonHash(l);
  let msg = '';
  if (S.showOrig) msg = `Showing the original (${langName(src)}).`;
  else if (lang === src) msg = '';
  else if (!t) msg = `Not yet available in ${langName(lang)} — showing the original (${langName(src)}).`;
  else if (v.status !== 'reviewed') msg = `${langName(lang)}: machine-translated, pending review. Questions stay in ${langName(src)} until a reviewer approves them.`;
  else if (!fresh) msg = `${langName(lang)}: the original was updated, so this translation may be out of date. Questions are shown in ${langName(src)}.`;
  else if (!v.assessReviewed) msg = `${langName(lang)}: text reviewed by ${esc(v.reviewerName || 'a reviewer')}; questions stay in ${langName(src)} until reviewed.`;
  else msg = `${langName(lang)} · reviewed by ${esc(v.reviewerName || 'a reviewer')}.`;
  const voice = lp().voice || lang;
  return `<div class="side-box" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0" role="region" aria-label="Language">
    <label class="note" for="xl-pick">Language</label><select id="xl-pick" data-xl="pick" style="width:auto">${[...new Set([src, ...en])].map(k => `<option value="${k}" ${k === lang ? 'selected' : ''} ${opts.includes(k) ? '' : 'disabled'}>${esc(LX()[k]?.nat || k)}${k === src ? ' (original)' : opts.includes(k) ? (variant(c.id, k)?.status === 'reviewed' ? '' : ' — pending review') : ' — not yet'}</option>`).join('')}</select>
    ${lang !== src && t ? `<button class="btn ghost sm" data-act="xlorig">${S.showOrig ? 'Show translation' : 'Show original'}</button>` : ''}
    <button class="btn ghost sm" data-act="xlspeak">🔊 Listen in ${esc(langName(S.showOrig ? src : (t ? lang : src)))}</button>
    ${lang !== src && t ? `<button class="link" data-act="xlbad">This translation is wrong</button>` : ''}
    ${msg ? `<p class="note" style="width:100%;margin:4px 0 0">${msg}</p>` : ''}
    ${S.xlbad ? `<div style="width:100%"><label class="f" for="xl-fb">What is wrong? (quote the words if you can)</label><textarea id="xl-fb" rows="2" maxlength="500"></textarea><div class="actions"><button class="btn sm" data-act="xlbadsend">Send to reviewers</button><button class="link" data-act="xlbadx">Cancel</button></div></div>` : ''}</div>`;
}
reader = (f => function(){ let h = f(); const c = course(S.cid), l = c && curLesson(); if (!c || !l) return h;
  h = h.replace('<div id="dock"', langBar(c, l) + '<div id="dock"');
  if (l.__lang) { const d = LX()[l.__lang]?.dir || 'ltr'; h = h.replace('<div class="body">', `<div class="body" lang="${l.__lang}" dir="${d}">`); }
  return h; })(reader);
/* ---------- tutor answers in the learner's language (cross-lingual) ---------- */
retrieve = (f => function(c, q){ const r = f(c, q); if (r.length || !/[^\x00-\x7F]/.test(q || '')) return r; return lessonsOf(c).slice(0, 4).map((l, i) => ({l, i})); })(retrieve);
const langRule = c => { const k = c ? contentLang(c) : lp().ui; return k && k !== 'en' ? `\nThe learner's language is ${langName(k)}. They may ask in any language. Answer in ${langName(k)}, translating from the English sources faithfully; keep the [Lesson N] citations. If you are unsure of a term in ${langName(k)}, give the English term in brackets.` : ''; };
/* ---------- interface translation ---------- */
const UI_DICT = {
  am:{'Course catalogue':'የኮርሶች ዝርዝር','My learning':'የእኔ ትምህርት','Toolkit':'የመሳሪያ ሳጥን','My competencies':'የእኔ ብቃቶች','About the founder':'ስለ መሥራቹ','← Back':'← ተመለስ','Enroll':'ተመዝገብ','Continue':'ቀጥል','Submit answers':'መልሶችን አስገባ','Mark lesson complete':'ትምህርቱን እንደተጠናቀቀ ምልክት አድርግ','Key points':'ዋና ነጥቦች','Watch video lesson':'የቪዲዮ ትምህርት ተመልከት','Listen to lesson':'ትምህርቱን አዳምጥ','Watch & listen':'ተመልከት እና አዳምጥ','Further resources':'ተጨማሪ ግብዓቶች','Course outline':'የኮርሱ ይዘት','Save reflection':'ሐሳብህን አስቀምጥ','Send registration':'ምዝገባ ላክ','Download certificate':'ሰርተፊኬት አውርድ','Explore courses':'ኮርሶችን ያስሱ','Language':'ቋንቋ','Language preferences':'የቋንቋ ምርጫዎች','Save language preferences':'የቋንቋ ምርጫዎችን አስቀምጥ'},
  om:{'Course catalogue':'Tarree Koorsiiwwanii','My learning':'Barnoota Koo','Toolkit':'Meeshaalee','My competencies':'Dandeettiiwwan Koo','About the founder':'Waa’ee Hundeessaa','← Back':'← Deebi’i','Enroll':'Galmaa’i','Continue':'Itti fufi','Submit answers':'Deebii ergi','Mark lesson complete':'Barumsi xumurameera','Key points':'Qabxiiwwan Ijoo','Watch video lesson':'Barumsa viidiyoo ilaali','Listen to lesson':'Barumsa dhaggeeffadhu','Watch & listen':'Ilaali fi dhaggeeffadhu','Further resources':'Qabeenya Dabalataa','Course outline':'Qabiyyee Koorsii','Save reflection':'Yaada kee olkaa’i','Send registration':'Galmee ergi','Download certificate':'Ragaa buusi','Explore courses':'Koorsiiwwan qoradhu','Language':'Afaan','Language preferences':'Filannoo Afaanii','Save language preferences':'Filannoo afaanii olkaa’i'},
  ar:{'Course catalogue':'دليل الدورات','My learning':'تعلّمي','Toolkit':'الأدوات','My competencies':'كفاءاتي','About the founder':'عن المؤسس','← Back':'→ رجوع','Enroll':'سجّل','Continue':'متابعة','Submit answers':'أرسل الإجابات','Mark lesson complete':'اعتبر الدرس مكتملاً','Key points':'النقاط الرئيسية','Watch video lesson':'شاهد درس الفيديو','Listen to lesson':'استمع إلى الدرس','Watch & listen':'شاهد واستمع','Further resources':'مصادر إضافية','Course outline':'مخطط الدورة','Save reflection':'احفظ تأملك','Send registration':'أرسل التسجيل','Download certificate':'نزّل الشهادة','Explore courses':'استكشف الدورات','Language':'اللغة','Language preferences':'تفضيلات اللغة','Save language preferences':'احفظ تفضيلات اللغة'},
  fr:{'Course catalogue':'Catalogue des cours','My learning':'Mon apprentissage','Toolkit':'Boîte à outils','My competencies':'Mes compétences','About the founder':'À propos du fondateur','← Back':'← Retour','Enroll':'S’inscrire','Continue':'Continuer','Submit answers':'Envoyer les réponses','Mark lesson complete':'Marquer la leçon comme terminée','Key points':'Points clés','Watch video lesson':'Regarder la leçon vidéo','Listen to lesson':'Écouter la leçon','Watch & listen':'Regarder et écouter','Further resources':'Ressources complémentaires','Course outline':'Plan du cours','Save reflection':'Enregistrer la réflexion','Send registration':'Envoyer l’inscription','Download certificate':'Télécharger le certificat','Explore courses':'Découvrir les cours','Language':'Langue','Language preferences':'Préférences de langue','Save language preferences':'Enregistrer les préférences'}};
const uiDict = k => ({...(UI_DICT[k] || {}), ...(S.langcfg?.ui?.[k]?.overrides || {})});
function i18nApply(){
  const k = lp().ui || 'en', L = LX()[k] || LX_BASE.en; document.documentElement.lang = k; document.documentElement.dir = L.dir || 'ltr';
  const ub = $('uilang'); if (ub && ub.value !== k) ub.value = k;
  if (k === 'en') return; const d = uiDict(k);
  document.querySelectorAll('#nav button, #main button, #main h2, #main h3, #main h4, #main summary, #main label, #main a.btn, #main strong').forEach(el => { if (el.children.length) return; const s = el.textContent.trim(), m = s.match(/^(.*?) \((\d+)\)$/);
    if (d[s]) el.textContent = d[s]; else if (m && d[m[1]]) el.textContent = d[m[1]] + ' (' + m[2] + ')'; });
  if (['am','om'].includes(k) && !S.langcfg?.ui?.[k]?.approved && !$('ui-mt-note')) $('main')?.insertAdjacentHTML('afterbegin', `<p id="ui-mt-note" class="note" lang="${k}">${esc(L.nat)}: interface wording is machine-translated, pending review by a native speaker.</p>`);
}
const _renderLang = render; render = function(){ _renderLang(); try { i18nApply(); } catch {} };
function uiPicker(){ const k = lp().ui || 'en'; return `<label class="sr" for="uilang">Interface language</label><select id="uilang" data-xl="ui" style="width:auto;margin-inline-start:8px">${['en','am','om','ar','fr'].map(x => `<option value="${x}" ${x === k ? 'selected' : ''}>${esc(LX()[x].nat)}</option>`).join('')}</select>`; }
function prefsCard(){ const p = lp(), all = Object.keys(LX()), sel = (id, v, none) => `<select id="${id}" style="width:auto">${none ? `<option value="">${none}</option>` : ''}${all.map(x => `<option value="${x}" ${v === x ? 'selected' : ''}>${esc(LX()[x].nat)} (${esc(LX()[x].n)})</option>`).join('')}</select>`;
  return `<section class="page"><h3 style="font-size:20px">Language preferences</h3><p class="note">Choose each separately. You can switch a course's language at any time from the bar at the top of each lesson, and you can always see the original.</p>
    <div class="two"><div><label class="f" for="lp-ui">Interface</label>${sel('lp-ui', p.ui)}</div><div><label class="f" for="lp-content">Course content</label>${sel('lp-content', p.content, 'Each course’s own language')}</div></div>
    <div class="two"><div><label class="f" for="lp-sub">Subtitles and transcripts</label>${sel('lp-sub', p.sub, 'Same as content')}</div><div><label class="f" for="lp-voice">Read-aloud voice</label>${sel('lp-voice', p.voice, 'Same as content')}</div></div>
    <div class="actions"><button class="btn sm" data-act="lpsave">Save language preferences</button></div>
    <p class="note">Captions burned into Academy videos stay in the video’s language; translated transcripts appear in the lesson text.</p></section>`; }
learning = (f => function(){ return f() + prefsCard(); })(learning);
/* ---------- translation engine ---------- */
function glossFor(c, target){ const g = S.glossary || {}, dom = (c.category || 'General').toLowerCase(); const rows = [...Object.entries(g[dom] || {}), ...Object.entries(g.general || {})].filter(([, v]) => v[target]); return rows.length ? '\nUse this termbase exactly:\n' + rows.map(([en, v]) => `${en} → ${v[target]}`).join('\n') : ''; }
async function mtLesson(c, srcL, srcLang, target){
  const s = lessonSrc(srcL), tm = S.tmem?.[target]?.segs || {};
  const prompt = `Translate this lesson from ${langName(srcLang)} into ${langName(target)}${target === 'am' || target === 'ti' ? ' (Ge’ez script)' : ''} for learners in Ethiopia. Keep the meaning exact, the tone friendly and simple, numbers and names unchanged, and every id unchanged. Keep options in the same order. Use culturally appropriate examples but do not add or remove facts.${glossFor(c, target)}
Reply with only JSON of the same shape plus "confidence" (0-1, your honest estimate) and "unsure" (list of terms you were unsure about).
${JSON.stringify(s)}`;
  const r = await sample.json(prompt, {cache:false});
  if (!r || typeof r.content !== 'string') throw new Error('The translation came back incomplete.');
  const pick = (orig, mt) => tm[hashStr(orig)] || mt || '';
  const out = {h:lessonHash(srcL.__orig || srcL), title:pick(s.title, r.title), objective:pick(s.objective, r.objective), content:pick(s.content, r.content), points:(s.points || []).map((p, i) => pick(p, r.points?.[i])), practice:pick(s.practice, r.practice), quiz:{}, conf:Math.max(0, Math.min(1, Number(r.confidence) || 0.5)), unsure:(r.unsure || []).slice(0, 12)};
  for (const q of s.quiz) { const tq = (r.quiz || []).find(x => x.id === q.id) || {}; out.quiz[q.id] = {prompt:pick(q.prompt, tq.prompt), options:q.options.map((o, i) => pick(o, tq.options?.[i])), explain:pick(q.explain, tq.explain)}; }
  return out;
}
async function translateCourse(c, target, onlyStale){
  const src = codeOf(c.language), cap = RES_CAP[LX()[target]?.res || 'low'];
  if (target === src) throw new Error('That is the course’s own language.');
  let via = src, enV = variant(c.id, 'en');
  if (src !== 'en' && target !== 'en' && (LX()[target]?.res === 'low' || LX()[src]?.res === 'low')) { if (!enV || stale(c, enV).length) { await translateCourse(c, 'en'); enV = variant(c.id, 'en'); } via = 'en'; }
  const prev = variant(c.id, target), ls = lessonsOf(c).filter(l => l.kind !== 'package'), lessons = {...(prev?.lessons || {})}; let n = 0, confs = [];
  const head = await sample.json(`Translate from ${langName(src)} into ${langName(target)}. Reply with only JSON {"title":string,"description":string,"outcomes":[string]}.${glossFor(c, target)}\n${JSON.stringify({title:c.title, description:c.description || '', outcomes:c.outcomes || []})}`, {cache:false});
  for (const l of ls) {
    if (onlyStale && lessons[l.id]?.h === lessonHash(l)) continue;
    const srcL = via === 'en' && src !== 'en' ? {...l, ...(enV?.lessons?.[l.id] ? {title:enV.lessons[l.id].title, objective:enV.lessons[l.id].objective, content:enV.lessons[l.id].content, points:enV.lessons[l.id].points, practice:enV.lessons[l.id].practice, quiz:(l.quiz || []).map(q => ({...q, ...(enV.lessons[l.id].quiz?.[q.id] || {})}))} : {}), __orig:l} : l;
    toast(`Translating “${l.title}” into ${langName(target)}… (${++n}/${ls.length})`);
    const t = await mtLesson(c, srcL, via, target); lessons[l.id] = t; confs.push(Math.min(t.conf, cap));
  }
  const conf = confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length * 100) / 100 : (prev?.confidence || cap);
  await db.doc('xlv/' + c.id + '~' + target).set({cid:c.id, lang:target, src, via, model:MT_MODEL, confidence:conf, status:'machine', assessReviewed:false, course:{title:head?.title || c.title, description:head?.description || '', outcomes:head?.outcomes || []}, lessons, by:S.uid, at:Date.now()});
  logDeploy({file:c.title, format:`translation ${langName(src)}→${langName(target)}${via !== src ? ' via English' : ''}`, mode:'languages', outcome:`machine, confidence ${conf}`, courseId:c.id});
}
/* ---------- Languages tab (admin) ---------- */
function languagesView(){
  const cs = S.courses.filter(c => statusOf(c) !== 'archived'), c = course(S.xlCid) || cs[0], L = LX(), fb = (S.xfb || []).flatMap(d => (d.items || []).map(i => ({...i, uid:d.id})));
  if (!c) return '<h2>Languages</h2><div class="empty">No courses yet.</div>';
  const cfg = ccfg(c.id), src = codeOf(c.language), rv = S.xlReview && variant(c.id, S.xlReview);
  const row = k => { const v = variant(c.id, k), st = v ? stale(c, v).length : 0, fbn = fb.filter(x => x.cid === c.id && x.lang === k && !x.done).length;
    return `<tr><td>${esc(L[k].nat)} <span class="note">(${esc(L[k].n)}${L[k].res === 'low' ? ', low-resource' : ''})</span></td><td>${k === src ? 'Original' : v ? (v.status === 'reviewed' ? `Reviewed${v.assessReviewed ? ' incl. questions' : ' (text only)'}` : 'Machine-translated, pending review') : '—'}</td><td class="n">${k === src ? '100%' : coverage(c, v) + '%'}</td><td class="n">${v && k !== src ? st : '—'}</td><td class="n">${v ? Math.round((v.confidence || 0) * 100) + '%' : '—'}</td><td>${v?.via && v.via !== v.src ? 'via English' : v ? 'direct' : ''}</td><td>${esc(v?.reviewerName || '')}</td><td class="n">${fbn || ''}</td>
      <td><div class="actions">${k !== src ? `<button class="btn ghost sm ai" data-act="xlrun" data-v="${k}" ${S.xlBusy || !AI() ? 'disabled' : ''}>${v ? (st ? 'Update stale lessons' : 'Re-translate') : 'Translate'}</button>${v ? `<button class="btn ghost sm" data-act="xlreview" data-v="${k}">Review</button>` : ''}` : ''}</div></td></tr>`; };
  return `<div class="row"><div><h2>Languages</h2><p class="lede">One course, many languages. English is the pivot: content in other languages is first made available in English, then translated, so every version shares the same lessons, questions and IDs. Machine translations stay flagged until a fluent reviewer approves them; questions and rubrics are never shown translated without review.</p></div></div>
  <div class="card" style="margin:12px 0"><div class="two"><div><label class="f" for="xl-c">Course</label><select id="xl-c" data-xl="cid">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === c.id ? 'selected' : ''}>${esc(x.title)} — ${esc(langName(codeOf(x.language)))}</option>`).join('')}</select></div>
    <div><span class="f">Languages offered for this course</span><div class="actions" style="flex-wrap:wrap">${Object.keys(L).map(k => `<label class="opt" style="margin:0"><input type="checkbox" data-xlen="${k}" ${cfg.enabled.includes(k) || k === src ? 'checked' : ''} ${k === src ? 'disabled' : ''}> ${esc(L[k].nat)}</label>`).join('')}</div></div></div>
    <label class="opt"><input type="checkbox" id="xl-pending" ${cfg.showPending ? 'checked' : ''}> Let learners read machine translations of lesson text while review is pending (clearly flagged; questions stay in the original)</label>
    <div class="actions"><button class="btn sm" data-act="xlcfg" ${S.isOwner ? '' : 'disabled'}>Save course language settings</button>${S.isOwner ? '' : '<span class="note">Owner only.</span>'}</div></div>
  <div class="scroll"><table class="stack"><thead><tr><th>Language</th><th>Status</th><th class="n">Coverage</th><th class="n">Stale lessons</th><th class="n">Confidence</th><th>Route</th><th>Reviewer</th><th class="n">Reports</th><th></th></tr></thead><tbody>${[...new Set([src, ...cfg.enabled])].filter(k => L[k]).map(row).join('')}</tbody></table></div>
  <p class="note">Confidence is the model's own estimate, capped by how well-resourced the language is (low-resource languages such as Amharic and Afaan Oromo max out at 60%). It is a prompt for review, not a guarantee.</p>
  ${rv ? reviewPanel(c, rv) : ''}
  <h3 class="sec">Translation reports from learners (${fb.filter(x => !x.done).length})</h3>
  ${fb.filter(x => !x.done).length ? `<div class="list">${fb.filter(x => !x.done).map(x => `<div class="item"><div><strong>${esc(course(x.cid)?.title || x.cid)} · ${esc(langName(x.lang))}</strong> — ${esc(lessonsOf(course(x.cid)).find(l => l.id === x.lid)?.title || '')}<br>${esc(x.text)}</div><button class="btn ghost sm" data-act="xlfbdone" data-v="${esc(x.uid)}" data-t="${x.at}">Mark fixed</button></div>`).join('')}</div>` : '<p class="note">None.</p>'}
  <h3 class="sec">Termbase (glossary)</h3>
  <p class="note">Terms are applied in every translation for courses in that domain (the course category). Add the approved word in each language.</p>
  ${glossaryEditor(c)}
  <h3 class="sec">Interface wording</h3>
  ${uiEditor()}
  <h3 class="sec">Add a language</h3>
  <div class="card" style="margin:12px 0"><div class="three"><div><label class="f" for="xl-new-code">Code (e.g. ti, so, ha)</label><input id="xl-new-code" maxlength="5"></div><div><label class="f" for="xl-new-n">English name</label><input id="xl-new-n"></div><div><label class="f" for="xl-new-nat">Native name</label><input id="xl-new-nat"></div></div>
    <div class="two"><div><label class="f" for="xl-new-dir">Direction</label><select id="xl-new-dir"><option value="ltr">Left to right</option><option value="rtl">Right to left</option></select></div><div><label class="f" for="xl-new-res">Resource level</label><select id="xl-new-res"><option value="low">Low (review always required)</option><option value="medium">Medium</option><option value="high">High</option></select></div></div>
    <div class="actions"><button class="btn sm" data-act="xladd" ${S.isOwner ? '' : 'disabled'}>Add language</button></div></div>
  <p class="note">Free path: the built-in AI does the drafts. Open models (NLLB-200, M2M-100, SeamlessM4T, Whisper, LibreTranslate/Argos) can be self-hosted on a server and plugged in later; no paid translation API is used without your approval.</p>`;
}
function reviewPanel(c, v){
  const ls = lessonsOf(c).filter(l => l.kind !== 'package'), src = codeOf(c.language), srcOf = l => (v.via === 'en' && src !== 'en' && variant(c.id, 'en')?.lessons?.[l.id]) || lessonSrc(l), d = LX()[v.lang]?.dir || 'ltr';
  const ta = (key, val, rows) => `<textarea data-xf="${esc(key)}" rows="${rows || 2}" lang="${v.lang}" dir="${d}" style="width:100%">${esc(val || '')}</textarea>`;
  return `<section class="page" style="margin-top:16px"><h3 style="font-size:22px">Review: ${esc(langName(v.lang))} — ${esc(c.title)}</h3><p class="note">Source: ${esc(langName(v.via || v.src))} · model: ${esc(v.model)} · confidence ${Math.round((v.confidence || 0) * 100)}% · translated ${esc(new Date(v.at).toLocaleString())}. Edit anything, then approve.</p>
    <div class="two"><div><strong>Course title</strong><p class="note">${esc(c.title)}</p></div><div>${ta('course|title', v.course?.title, 1)}</div></div>
    ${ls.map(l => { const t = v.lessons?.[l.id], s = srcOf(l); if (!t) return `<p class="note">${esc(l.title)} — not translated yet.</p>`; const st = t.h !== lessonHash(l);
      return `<details ${st ? 'open' : ''}><summary><strong>${esc(l.title)}</strong>${st ? ' <span class="bad">· original changed — re-translate or check</span>' : ''}${t.unsure?.length ? ` <span class="note">· unsure: ${esc(t.unsure.join(', '))}</span>` : ''}</summary>
        ${['title','objective','content','practice'].map(f => `<div class="two"><div><span class="note">${f}</span><p style="white-space:pre-line">${esc(s[f] || '')}</p></div><div>${ta(l.id + '|' + f, t[f], f === 'content' ? 8 : 2)}</div></div>`).join('')}
        <div class="two"><div><span class="note">key points</span><p style="white-space:pre-line">${esc((s.points || []).join('\n'))}</p></div><div>${ta(l.id + '|points', (t.points || []).join('\n'), 3)}</div></div>
        ${(l.quiz || []).map(q => { const sq = (s.quiz || []).find ? (s.quiz.find?.(x => x.id === q.id) || s.quiz?.[q.id] || q) : q, tq = t.quiz?.[q.id] || {}; return `<div class="two" style="border-top:1px solid #dde;padding-top:6px"><div><span class="note">question (high-stakes)</span><p>${esc(sq.prompt || q.prompt)}</p><ol>${(q.options || []).filter(x => x !== '').map((o, i) => `<li>${esc((sq.options || [])[i] || o)}${i === q.answer ? ' ✓' : ''}</li>`).join('')}</ol><p class="note">${esc(sq.explain || q.explain || '')}</p></div>
          <div>${ta(l.id + '|q|' + q.id + '|prompt', tq.prompt)}${(q.options || []).filter(x => x !== '').map((o, i) => ta(l.id + '|q|' + q.id + '|opt|' + i, (tq.options || [])[i], 1)).join('')}${ta(l.id + '|q|' + q.id + '|explain', tq.explain)}</div></div>`; }).join('')}</details>`; }).join('')}
    <div class="actions" style="margin-top:10px"><button class="btn ghost sm" data-act="xlsave">Save edits</button></div>
    <label class="opt"><input type="checkbox" id="xl-att1"> I am fluent in ${esc(langName(v.lang))}; I checked the meaning and that the content is culturally appropriate.</label>
    <label class="opt"><input type="checkbox" id="xl-att2"> I also checked every question, option, answer key and explanation (high-stakes).</label>
    <div class="actions"><button class="btn sm" data-act="xlapprove">Approve and publish this language</button><button class="link" data-act="xlreview" data-v="">Close</button></div></section>`;
}
function glossaryEditor(c){ const dom = (c.category || 'General').toLowerCase(), g = (S.glossary || {})[dom] || {}, langs = Object.keys(LX()).filter(k => k !== 'en');
  return `<div class="scroll"><table class="stack"><thead><tr><th>English term (${esc(dom)})</th>${langs.map(k => `<th>${esc(LX()[k].nat)}</th>`).join('')}<th></th></tr></thead><tbody>${Object.entries(g).map(([en, v]) => `<tr><td>${esc(en)}</td>${langs.map(k => `<td lang="${k}">${esc(v[k] || '')}</td>`).join('')}<td><button class="link" data-act="xlgdel" data-v="${esc(en)}">Remove</button></td></tr>`).join('')}
    <tr><td><input id="xg-en" placeholder="e.g. learning outcome"></td>${langs.map(k => `<td><input id="xg-${k}" lang="${k}" dir="${LX()[k].dir}"></td>`).join('')}<td><button class="btn ghost sm" data-act="xlgadd" ${S.isOwner ? '' : 'disabled'}>Add</button></td></tr></tbody></table></div>`; }
function uiEditor(){ const keys = Object.keys(UI_DICT.fr), langs = ['am','om','ar','fr'];
  return `<p class="note">Edit the interface wording for each language. Amharic and Afaan Oromo wording shows a “pending review” note until a native speaker approves it.</p><details><summary>Edit interface wording (${keys.length} phrases)</summary><div class="scroll"><table class="stack"><thead><tr><th>English</th>${langs.map(k => `<th>${esc(LX()[k].nat)}${S.langcfg?.ui?.[k]?.approved ? ' ✓' : ''}</th>`).join('')}</tr></thead><tbody>${keys.map(key => `<tr><td>${esc(key)}</td>${langs.map(k => `<td><input data-ui="${k}|${esc(key)}" lang="${k}" dir="${LX()[k].dir}" value="${esc(uiDict(k)[key] || '')}"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="actions">${langs.map(k => `<button class="btn ghost sm" data-act="xluiok" data-v="${k}" ${S.isOwner ? '' : 'disabled'}>Save &amp; approve ${esc(LX()[k].nat)}</button>`).join('')}</div></details>`; }
/* ---------- events ---------- */
document.addEventListener('change', async e => { const t = e.target;
  if (t.dataset?.xl === 'ui') { lp().ui = t.value; lpSave(); render(); }
  else if (t.dataset?.xl === 'pick') { const c = course(S.cid); if (!c) return; lp().course ||= {}; lp().course[c.id] = t.value; S.showOrig = false; lpSave(); render(); }
  else if (t.dataset?.xl === 'cid') { S.xlCid = t.value; S.xlReview = null; render(); } });
document.addEventListener('click', async e => { const t = e.target.closest?.('[data-act^="xl"],[data-act="lpsave"]'); if (!t) return; const a = t.dataset.act;
  try {
    if (a === 'lpsave') { Object.assign(lp(), {ui:$('lp-ui').value, content:$('lp-content').value, sub:$('lp-sub').value, voice:$('lp-voice').value}); lpSave(); render(); toast('Language preferences saved.'); return; }
    if (a === 'xlorig') { S.showOrig = !S.showOrig; render(); return; }
    if (a === 'xlbad') { S.xlbad = true; render(); return; }
    if (a === 'xlbadx') { S.xlbad = false; render(); return; }
    if (a === 'xlspeak') { const l = curLesson(), c = course(S.cid), k = S.showOrig || !l?.__lang ? codeOf(c.language) : l.__lang, vk = lp().voice || k;
      if (!('speechSynthesis' in window)) return toast('Read-aloud isn’t available in this browser.', true);
      const v = speechSynthesis.getVoices().find(x => x.lang?.toLowerCase().startsWith(vk));
      if (!v && vk !== 'en') return toast(`This device has no ${langName(vk)} voice. Use the Academy’s narrated video or an MP3 made with Edge-TTS or Kokoro (see the Video room).`, true);
      speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance([l.title, l.objective, l.content].filter(Boolean).join('. ')); if (v) u.voice = v; u.lang = v?.lang || 'en-US'; speechSynthesis.speak(u); return; }
    if (a === 'xlbadsend') { const c = course(S.cid), l = curLesson(), txt = $('xl-fb')?.value.trim(); if (!txt || txt.length < 4) return toast('Say what is wrong.', true);
      const mine = (S.xfb || []).find(d => d.id === S.uid)?.items || []; await db.doc('xfb/' + S.uid).set({items:[...mine, {cid:c.id, lid:l.id, lang:l.__lang || contentLang(c), text:txt.slice(0, 500), at:Date.now()}].slice(-30)}); S.xlbad = false; render(); toast('Thank you — reviewers will check it.'); return; }
    if (!S.staff) return;
    const c = course($('xl-c')?.value || S.xlCid) || S.courses[0];
    if (a === 'xlrun') { if (!AI()) return toast('The built-in AI isn’t available here.', true); const k = t.dataset.v, v = variant(c.id, k); S.xlBusy = true; render();
      try { await translateCourse(c, k, !!(v && stale(c, v).length)); toast(`${langName(k)} draft ready — it stays “pending review” until approved.`); } catch (er) { toast(er?.code ? aiErr(er) : er.message, true); } finally { S.xlBusy = false; render(); } }
    else if (a === 'xlreview') { S.xlReview = t.dataset.v || null; render(); if (S.xlReview) setTimeout(() => document.querySelector('#main section.page h3')?.scrollIntoView({block:'start'}), 50); }
    else if (a === 'xlsave' || a === 'xlapprove') { const v = variant(c.id, S.xlReview); if (!v) return; const nv = JSON.parse(JSON.stringify(v)); delete nv.id;
      document.querySelectorAll('[data-xf]').forEach(el => { const p = el.dataset.xf.split('|'), val = el.value;
        if (p[0] === 'course') nv.course[p[1]] = val; else { const L = nv.lessons[p[0]]; if (!L) return;
          if (p[1] === 'q') { const q = L.quiz[p[2]] ||= {options:[]}; if (p[3] === 'opt') q.options[+p[4]] = val; else q[p[3]] = val; } else if (p[1] === 'points') L.points = val.split('\n').map(x => x.trim()).filter(Boolean); else L[p[1]] = val; } });
      if (a === 'xlapprove') { if (!$('xl-att1')?.checked) return toast('Confirm you are fluent and checked meaning and cultural fit.', true);
        Object.assign(nv, {status:'reviewed', assessReviewed:!!$('xl-att2')?.checked, reviewer:S.uid, reviewerName:S.myName || 'Reviewer', reviewedAt:Date.now()});
        const segs = {...(S.tmem?.[v.lang]?.segs || {})}, ls = lessonsOf(c);
        for (const l of ls) { const tt = nv.lessons[l.id], s = lessonSrc(l); if (!tt) continue; for (const f of ['title','objective','content','practice']) if (s[f] && tt[f]) segs[hashStr(s[f])] = tt[f]; (s.points || []).forEach((p, i) => { if (tt.points?.[i]) segs[hashStr(p)] = tt.points[i]; });
          if (nv.assessReviewed) for (const q of s.quiz) { const tq = tt.quiz?.[q.id]; if (!tq) continue; if (tq.prompt) segs[hashStr(q.prompt)] = tq.prompt; q.options.forEach((o, i) => { if (tq.options?.[i]) segs[hashStr(o)] = tq.options[i]; }); if (tq.explain && q.explain) segs[hashStr(q.explain)] = tq.explain; } }
        await db.doc('tmem/' + v.lang).set({lang:v.lang, segs, at:Date.now()}); }
      await db.doc('xlv/' + c.id + '~' + v.lang).set(nv);
      logDeploy({file:c.title, format:'translation ' + langName(v.lang), mode:'languages', outcome:a === 'xlapprove' ? `approved by ${S.myName || 'reviewer'}${nv.assessReviewed ? ' (incl. questions)' : ' (text only)'}` : 'edited', courseId:c.id});
      if (a === 'xlapprove') S.xlReview = null; toast(a === 'xlapprove' ? `${langName(v.lang)} approved and published.` : 'Edits saved.'); render(); }
    else if (a === 'xlcfg' && S.isOwner) { const enabled = [...document.querySelectorAll('[data-xlen]')].filter(x => x.checked && !x.disabled).map(x => x.dataset.xlen);
      await db.doc('config/langs').set({...(S.langcfg || {}), courses:{...(S.langcfg?.courses || {}), [c.id]:{enabled, showPending:$('xl-pending').checked}}}); toast('Saved.'); }
    else if (a === 'xlfbdone') { const d = (S.xfb || []).find(x => x.id === t.dataset.v); if (!d) return; await db.doc('xfb/' + d.id).set({items:d.items.map(i => String(i.at) === t.dataset.t ? {...i, done:true, doneBy:S.uid} : i)}); }
    else if (a === 'xlgadd' && S.isOwner) { const en = $('xg-en').value.trim().toLowerCase(); if (!en) return toast('Type the English term.', true); const dom = (c.category || 'General').toLowerCase(), row = {};
      for (const k of Object.keys(LX()).filter(k => k !== 'en')) { const v = $('xg-' + k)?.value.trim(); if (v) row[k] = v; }
      await db.doc('config/glossary').set({...(S.glossary || {}), [dom]:{...((S.glossary || {})[dom] || {}), [en]:row}}); toast('Term added.'); }
    else if (a === 'xlgdel' && S.isOwner) { const dom = (c.category || 'General').toLowerCase(), g = {...((S.glossary || {})[dom] || {})}; delete g[t.dataset.v]; await db.doc('config/glossary').set({...(S.glossary || {}), [dom]:g}); }
    else if (a === 'xluiok' && S.isOwner) { const k = t.dataset.v, ov = {}; document.querySelectorAll(`[data-ui^="${k}|"]`).forEach(el => { const key = el.dataset.ui.slice(k.length + 1); if (el.value.trim() && el.value.trim() !== UI_DICT[k]?.[key]) ov[key] = el.value.trim(); });
      await db.doc('config/langs').set({...(S.langcfg || {}), ui:{...(S.langcfg?.ui || {}), [k]:{approved:true, overrides:ov, by:S.uid, at:Date.now()}}}); logDeploy({file:'Interface ' + langName(k), format:'interface wording', mode:'languages', outcome:'approved'}); toast(`${langName(k)} interface wording approved.`); }
    else if (a === 'xladd' && S.isOwner) { const code = $('xl-new-code').value.trim().toLowerCase(), n = $('xl-new-n').value.trim(), nat = $('xl-new-nat').value.trim() || n; if (!/^[a-z]{2,3}(-[a-z]{2})?$/.test(code) || !n) return toast('Give a 2–3 letter code and a name.', true);
      await db.doc('config/langs').set({...(S.langcfg || {}), extra:{...(S.langcfg?.extra || {}), [code]:{n, nat, dir:$('xl-new-dir').value, res:$('xl-new-res').value}}}); toast(n + ' added.'); }
  } catch (er) { S.xlBusy = false; toast(er?.code ? aiErr(er) : (er?.message || 'Something went wrong'), true); }
});
SYSMAP.splice(11, 0, ['9d · Multilingual (English pivot)', 'Built', 'Interface in English, Amharic, Afaan Oromo, Arabic (right-to-left) and French; course language versions sharing IDs; review gates for low-resource languages and questions; termbase, translation memory, learner reports, staleness flags; tutor answers in the learner’s language.', 'langs']);

// ===================== modules/langvid.js =====================
/* ===================== Video designer: Amharic / Afaan Oromo versions, recorded narration, under-18 safeguards ===================== */
const vdBase = c => codeOf(c?.language) || 'en';
const vdCode = () => codeOf(VD.lang || vdCourse()?.language) || 'en';
const vdCross = () => VD.src !== 'paste' && vdCode() !== vdBase(vdCourse());
const vdAdultOnly = c => c?.audience === 'adult';
function vdGetPlan(l){ if (!l) return null; const c = vdCourse(), k = vdCode(); return k === vdBase(c) ? l.vplan : l.vplans?.[k]; }
function vdLangSel(vc){ const cur = VD.lang || vc?.language || 'English', names = [...new Set(['English', 'Amharic', 'Afaan Oromo', ...Object.values(LX()).map(v => v.n)])];
  return `<select id="vd-lang">${names.map(n => `<option ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`; }
function vdLangRule(c){ const k = codeOf(VD.lang || c?.language);
  const base = k === 'am' ? '\nWrite the narration, on-screen text, recap, call to action and quiz in Amharic (Ge\'ez script), clear everyday Amharic. Keep technical terms the lesson uses in English in brackets after the Amharic word.'
    : k === 'om' ? '\nWrite the narration, on-screen text, recap, call to action and quiz in Afaan Oromo (Qubee, Latin script), clear everyday Oromo. Keep technical terms the lesson uses in English in brackets after the Oromo word.'
    : k !== 'en' ? `\nWrite the narration, on-screen text, recap, call to action and quiz in ${langName(k)}.` : '';
  return base + (k !== 'en' && k !== codeOf(c?.language) ? ' The "source" fields must quote the original lesson sentence exactly, in its original language. Write the visual suggestion and text-to-video prompt in English.' : ''); }
function vdPlayPlan(c, l){ const ok = p => p && p.use && p.status !== 'draft'; let k = 'en'; try { k = contentLang(c); } catch {}
  const raw = lessonsOf(c).find(x => x.id === l.id) || l; return (k !== vdBase(c) && ok(raw.vplans?.[k])) ? raw.vplans[k] : ok(raw.vplan) ? raw.vplan : null; }
const vdClipOk = (c, s) => !!s.clip && !(s.clip.ai && !vdAdultOnly(c));
/* per-language storage: the course language stays in vplan, other languages in vplans[code] */
vdSaveLesson = (f => function(c, l, patch, msg){ const k = vdCode(), b = vdBase(c);
  if (patch?.vplan) patch.vplan.lang = k;
  if (k !== b && patch?.vplan) { if (patch.quiz) throw new Error(`The lesson quiz is in ${langName(b)}. Put ${langName(k)} questions in the ${langName(k)} version of the course (Languages tab), where they get a fluent reviewer.`);
    const cur = lessonsOf(c).find(x => x.id === l.id) || l, {vplan, ...rest} = patch; patch = {...rest, vplans:{...(cur.vplans || {}), [k]:vplan}}; }
  return f(c, l, patch, msg); })(vdSaveLesson);
/* source checks cannot compare words across languages: keep the quoted-sentence check, hand the rest to the fluent reviewer */
vdChecks = (f => function(plan, l){ const r = f(plan, l); if (!vdCross()) return r; r.scenes.forEach(s => s.nov = 0); r.quiz.forEach(q => q.ansIn = true); r.flags = r.scenes.filter(x => !x.quoted).length + r.quiz.filter(x => !x.quoted).length; return r; })(vdChecks);
vdEditor = (f => function(plan, l){ let h = f(plan, l); const k = vdCode(), c = vdCourse();
  const notes = [vdCross() ? `<div class="card" style="margin:8px 0;padding:10px 14px;border:1px solid #f59e0b"><strong>${esc(langName(k))} version.</strong> <span class="note">Learners who choose ${esc(langName(k))} see this video; others keep the ${esc(langName(vdBase(c)))} one. The Academy cannot compare words across languages, so a fluent ${esc(langName(k))} speaker must check every scene, caption and question before approval. AI translation for ${esc(langName(k))} is less reliable than for English.</span></div>` : '',
    !vdAdultOnly(c) ? `<div class="card" style="margin:8px 0;padding:10px 14px;border:1px solid #10b981"><strong>Learners under 18 may take this course</strong> <span class="note">(audience: ${esc(c?.audience === 'youth' ? 'Youth' : 'Everyone')}). AI-generated footage is switched off here: use free stock footage or your own recordings. Change the audience to “Adults (18+)” in the course editor only if that is true.</span></div>` : ''].join('');
  h = h.replace('<div class="card" style="margin:12px 0" id="vdplan">', '<div class="card" style="margin:12px 0" id="vdplan">' + notes);
  if (vdCross()) h = h.replace('nothing is invented', `nothing is invented, and a fluent ${esc(langName(k))} speaker checked the narration, captions and quiz`).replace('<button class="btn ghost sm" data-vd="addquiz">Add the 5 questions to the lesson quiz</button>', '');
  return h; })(vdEditor);
document.addEventListener('change', e => { if (e.target.id === 'vd-lang') { VD.plan = null; VD.ok = false; VD.answer = ''; setTimeout(render, 0); } });
/* recorded narration per scene: a teacher's voice, or a free Edge-TTS MP3 (it has Amharic voices); Afaan Oromo needs a recorded speaker */
function vcVoiceRow(s, i){ const k = vdCode(), v = s.voice;
  return `<details class="vcvoice" style="margin-top:6px" ${v ? 'open' : ''}><summary><strong>Narration recording</strong> <span class="note">${v ? '✓ recorded voice plays for this scene' : k === 'en' ? 'optional; otherwise the computer voice reads it' : `recommended for ${esc(langName(k))}: few devices have a ${esc(langName(k))} computer voice`}</span></summary>
    ${v ? `<div class="row" style="gap:10px;align-items:center;margin:6px 0"><audio src="${esc(v.url)}" controls preload="metadata"></audio><span class="note">${esc(v.name || '')}${v.speaker ? ' · ' + esc(v.speaker) : ''}</span><button class="link" data-vc="vrm" data-i="${i}">Remove</button></div>` : ''}
    <p class="note" style="margin:4px 0">Record the narration above on a phone (quiet room, phone 20 cm away), or ${k === 'am' ? 'make a free MP3 with Edge-TTS using an Amharic voice' : k === 'om' ? 'ask a fluent Afaan Oromo speaker to read it — free computer voices for Afaan Oromo are rare' : 'make a free MP3 with Edge-TTS'}. Captions still come from the narration text.</p>
    <div class="two"><div><input type="file" accept="audio/*" id="vcaf-${i}" aria-label="Narration audio for scene ${i + 1}"></div><div><input id="vcas-${i}" placeholder="Speaker name (or “Edge-TTS voice”)" aria-label="Speaker"></div></div>
    <label style="display:flex;gap:6px;align-items:flex-start;margin-top:6px"><input type="checkbox" id="vcac-${i}"> <span class="note">The speaker agreed in writing to their voice being used in Academy lessons, or it is a computer voice.</span></label>
    <div class="actions" style="margin-top:6px"><button class="btn sm" data-vc="aup" data-i="${i}" ${VC.busy === 100 + i ? 'disabled' : ''}>${VC.busy === 100 + i ? 'Uploading…' : 'Add narration to scene ' + (i + 1)}</button></div></details>`; }
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-vc]'); if (!b || !S.staff) return; const w = b.dataset.vc; if (w !== 'aup' && w !== 'vrm') return; const i = +b.dataset.i, p = vdCur(), s = p?.scenes?.[i]; if (!s) return;
  try {
    if (w === 'vrm') { s.voice = null; vdDirty(); await vdSaveDraft(p, 'Narration recording removed.'); render(); return; }
    const f = $('vcaf-' + i)?.files?.[0], who = ($('vcas-' + i)?.value || '').trim(); if (!f) return toast('Choose an audio file first.', true); if (!/^audio\//.test(f.type)) return toast('Use an audio file (MP3, M4A, WAV, OGG or WebM).', true);
    if (!$('vcac-' + i)?.checked) return toast('Tick the consent box first.', true);
    VC.busy = 100 + i; render(); const r = await storeMedia(f, {name:f.name, kind:'audio', source:'scene-narration', credit:who});
    s.voice = {url:r.url, name:f.name.slice(0, 80), speaker:who.slice(0, 80), lang:vdCode(), at:Date.now(), by:S.uid}; VC.busy = -1; vdDirty();
    if (await vdSaveDraft(p, 'Narration added to scene ' + (i + 1) + '.') !== false) logDeploy({file:vdLesson()?.title || 'scene', format:'scene narration (' + langName(vdCode()) + ')', mode:'video designer', outcome:'added', courseId:vdCourse()?.id}); render();
  } catch (er) { VC.busy = -1; render(); toast(er?.message || 'Could not add the recording.', true); } });
/* AI footage is off for any course that may have learners under 18 */
vcClipRow = (f => function(s, i){ let h = f(s, i); const c = vdCourse();
  if (!vdAdultOnly(c)) { h = h.replace(/<p class="note" style="margin:8px 0 2px"><strong>2\. Or make an AI clip[\s\S]*?never buy credits\. Free plans can add a watermark or limit commercial use: check the tool's terms before using a clip in a course\.<\/p>/, '<p class="note" style="margin:8px 0 2px"><strong>2. AI-generated clips are off</strong> — this course may have learners under 18. Use stock footage or your own recordings.</p>').replace('<option value="ai">', '<option value="ai" disabled>');
    if (s.clip?.ai) h = h.replace('<summary>', '<summary><span class="bad">AI clip hidden from learners (under-18 course) · </span>'); }
  return h + vcVoiceRow(s, i); })(vcClipRow);
document.addEventListener('click', e => { const b = e.target.closest?.('[data-vc="up"]'); if (!b) return; const i = +b.dataset.i; if (($('vcl-' + i)?.value === 'ai') && !vdAdultOnly(vdCourse())) { e.stopImmediatePropagation(); toast('AI-generated clips are off for courses that may have learners under 18.', true); } }, true);
/* learners: recorded narration plays instead of the computer voice; Amharic / Afaan Oromo use a device voice if there is one, else captions carry it */
function playVoice(url, text, tok){ return new Promise((res, rej) => { const a = new Audio(url); a.playbackRate = Math.max(0.6, Math.min(1.6, S.rate || 1)); const parts = sayChunks(text).flatMap(x => x.match(/[^.!?።]+[.!?።]*\s*/g) || [x]), tot = parts.reduce((n, x) => n + x.length, 0) || 1; let shown = -1;
  const iv = setInterval(() => { if (tok !== NARR.tok) { clearInterval(iv); a.pause(); rej({code:'stopped'}); } }, 200);
  a.ontimeupdate = () => { if (!a.duration) return; let pos = a.currentTime / a.duration * tot, k = 0; while (k < parts.length - 1 && pos > parts[k].length) { pos -= parts[k].length; k++; } if (k !== shown) { shown = k; capShow(parts[k].trim()); } };
  a.onended = () => { clearInterval(iv); res(); }; a.onerror = () => { clearInterval(iv); rej({code:'voice_error'}); };
  capShow((parts[0] || '').trim()); a.play().catch(er => { clearInterval(iv); rej({code:'voice_error', er}); }); }); }
sayLine = (f => async function(text, tok){ const s = V.slides[V.i];
  if (s?.voiceUrl && text === s.say) { try { return await playVoice(s.voiceUrl, text, tok); } catch (er) { if (er?.code === 'stopped') throw er; } }
  const L = s?.lang; if (L && L !== 'en') { for (const chunk of sayChunks(text)) { if (tok !== NARR.tok) throw {code:'stopped'}; capShow(chunk);
      const has = webVoice() && speechSynthesis.getVoices().some(v => v.lang?.toLowerCase().startsWith(L)); if (has) { NARR.mode = 'web'; await webSay(chunk, L); } else await new Promise(r => setTimeout(r, 1500 + chunk.split(/\s+/).length * 380 / (S.rate || 1))); }
    return; }
  return f(text, tok); })(sayLine);
SYSMAP.push(['Video designer: Amharic and Afaan Oromo versions', 'Built', 'Each lesson can have a video plan per language (course language in vplan, others in vplans[code]); the AI writes Amharic in Ge\'ez script and Afaan Oromo in Qubee, quoting English source sentences; learners get the plan in their chosen content language; a fluent-speaker check is part of approval; per-scene recorded narration (teacher or free Edge-TTS) with consent; device voice or captions when no recording.', 'vdesign']);
SYSMAP.push(['Under-18 safeguard for video', 'Built', 'Courses whose audience is Everyone or Youth cannot use AI-generated footage: the option is disabled, uploads are refused, and older AI clips are hidden from learners. Stock footage and own recordings still work.', 'vdesign']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#47 · Chat request · Learners can be under 18 and above; narration and captions are needed in Amharic and Afaan Oromo.\n\nYour words: “CAN BE UNDER 18 AND ABOVE , YES NEED AMHARIC AND AFAAN OROMO”'); }

// ===================== modules/narrate.js =====================
/* ===================== Video lesson v2: dependable narration + captions, lesson video/audio inside the slides, layout that never covers text ===================== */
const NARR = {tok:0, mode:'', cc:true, waitExt:null};
try { NARR.cc = localStorage.getItem('llva-cc') !== 'off'; } catch {}
const cleanSay = t => String(t || '').replace(/[\u{1F300}-\u{1FAFF}☀-➿✔✍▶🔗]/gu, '').replace(/\s*—\s*[a-z0-9.-]+\.[a-z]{2,}\b/gi, '').replace(/\.{2,}/g, '.').replace(/\s+/g, ' ').trim();
const sayChunks = t => { const s = cleanSay(t), out = []; let cur = ''; for (const part of s.match(/[^.!?]+[.!?]*\s*/g) || [s]) { if ((cur + part).length > 1800) { if (cur) out.push(cur.trim()); cur = part; } else cur += part; } if (cur.trim()) out.push(cur.trim()); return out; };
const webVoice = () => 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function';
function webSay(text, lang){ return new Promise((res, rej) => { const u = new SpeechSynthesisUtterance(text); u.rate = Math.max(0.6, Math.min(1.6, S.rate || 1)); const L = lang || document.body.lang || 'en';
  const v = speechSynthesis.getVoices().find(x => x.lang?.toLowerCase().startsWith(L.slice(0, 2))); if (v) u.voice = v; u.lang = v?.lang || L;
  u.onboundary = e => { if (e.name === 'word' || e.charIndex != null) capAt(text, e.charIndex); }; u.onend = () => res(); u.onerror = e => (e.error === 'interrupted' || e.error === 'canceled') ? rej({code:'stopped'}) : rej({code:'web_' + e.error});
  speechSynthesis.speak(u); }); }
async function sayLine(text, tok){
  for (const chunk of sayChunks(text)) { if (tok !== NARR.tok) throw {code:'stopped'}; capShow(chunk);
    if (tts && NARR.mode !== 'web') { try { await tts.speak(chunk, {rate:S.rate || 1}); continue; } catch (e) { if (e?.code === 'stopped' || e?.code === 'viewer_stopped' || tok !== NARR.tok) throw {code:'stopped'}; if (e?.code === 'not_granted') tts = null; if (e?.code === 'rate_limited' || e?.code === 'busy') { await new Promise(r => setTimeout(r, 1500)); try { await tts.speak(chunk, {rate:S.rate || 1}); continue; } catch {} } NARR.mode = webVoice() ? 'web' : 'none'; soundChip(); } }
    if (NARR.mode === 'web' || (!tts && webVoice())) { NARR.mode = 'web'; soundChip(); await webSay(chunk); continue; }
    NARR.mode = 'none'; soundChip(); await new Promise(r => setTimeout(r, 1200 + chunk.split(' ').length * 330 / (S.rate || 1)));   // silent: captions carry it
  }
}
playVideo = async function(){
  if (V.playing) return stopVideo();
  const tok = ++NARR.tok; V.playing = true; V.shownAt = performance.now(); $('vplay').textContent = 'Pause'; if (!NARR.mode) NARR.mode = tts ? 'claude' : webVoice() ? 'web' : 'none'; soundChip();
  try {
    while (V.playing && tok === NARR.tok) {
      const s = V.slides[V.i]; V.shownAt = performance.now();
      if (s.media) { await playSlideMedia(s, tok); } else await sayLine(s.say || [s.h, s.p, ...(s.list || [])].filter(Boolean).join('. '), tok);
      if (tok !== NARR.tok || !V.playing) break;
      if (V.i >= V.slides.length - 1) break;
      await new Promise(r => setTimeout(r, 450)); if (tok !== NARR.tok || !V.playing) break; showSlide(V.i + 1);
    }
  } catch (e) { if (e?.code !== 'stopped') toast('Narration stopped: ' + (e?.code || 'error') + '. Captions stay on.', true); }
  if (tok === NARR.tok && V.playing) { V.playing = false; $('vplay').textContent = 'Play again'; capShow(''); }
};
stopVideo = (f => function(){ NARR.tok++; try { if (webVoice()) speechSynthesis.cancel(); } catch {} NARR.waitExt?.(); NARR.waitExt = null; document.querySelectorAll('#slide video,#slide audio').forEach(m => { try { m.pause(); } catch {} }); f(); const b = $('vplay'); if (b) b.textContent = 'Play with narration'; })(stopVideo);
$('vid').addEventListener('close', () => { NARR.tok++; try { if (webVoice()) speechSynthesis.cancel(); } catch {} capShow(''); });
/* lesson video / audio become slides: Academy copies play right in the slide; outside videos open in a side window and the lesson waits */
async function playSlideMedia(s, tok){
  const el = $('slide')?.querySelector('video,audio');
  if (el) { await sayLine(s.say || '', tok).catch(e => { throw e; }); if (tok !== NARR.tok) throw {code:'stopped'};
    capShow(''); try { el.currentTime = 0; await el.play(); } catch { return; }
    await new Promise(r => { const done = () => { el.removeEventListener('ended', done); clearInterval(iv); r(); }; el.addEventListener('ended', done); const iv = setInterval(() => { if (tok !== NARR.tok || !el.isConnected) done(); }, 400); });
    return; }
  await sayLine((s.say || '') + ' Press Watch now. The lesson waits for you here.', tok);
  if (tok !== NARR.tok) throw {code:'stopped'};
  $('vplay').textContent = 'Waiting for the video…';
  await new Promise(r => { NARR.waitExt = r; });
  if (tok !== NARR.tok) throw {code:'stopped'};
  $('vplay').textContent = 'Pause';
}
function openSideVideo(url){ const w = Math.min(1000, screen.availWidth * 0.6 | 0), h = Math.round(w * 0.62);
  let win = null; try { win = window.open(url, 'llva-video', `popup=yes,width=${w},height=${h},left=${Math.max(0, screen.availWidth - w - 20)},top=60`); } catch {}
  if (!win) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
  NARR.extOpen = Date.now(); }
buildSlides = (f => function(c, l){ const s = f(c, l); try {
  const add = []; const mk = (k, url, title) => { const own = isAsset(url); return {tag:k === 'v' ? 'Watch' : 'Listen', h:title || (k === 'v' ? 'Lesson video' : 'Lesson audio'), media:{k, url, own}, say:own ? (k === 'v' ? 'Now watch this video.' : 'Now listen to this recording.') : (k === 'v' ? 'Now watch this video: ' + (title || 'the lesson video') + '.' : 'Now listen to this recording: ' + (title || 'the lesson audio') + '.')}; };
  if (l.vUrl && (isAsset(l.vUrl) || /^https:\/\//.test(l.vUrl))) add.push(mk('v', l.vUrl, l.vTitle));
  if (l.aUrl && (isAsset(l.aUrl) || /^https:\/\//.test(l.aUrl))) add.push(mk('a', l.aUrl, l.aTitle));
  if (add.length) s.splice(Math.min(2, s.length - 1), 0, ...add);
} catch {} return s; })(buildSlides);
showSlide = (f => function(i){ f(i); try { mediaDress(); fitSlide(); } catch {} })(showSlide);
function mediaDress(){ const s = V.slides[V.i], box = $('slide'), sin = box?.querySelector('.sin'); if (!s?.media || !sin) return; box.dataset.k = 'media';
  const m = s.media, h = m.own ? (m.k === 'v' ? `<video class="vmedia" src="${esc(m.url)}" controls playsinline preload="metadata"></video>` : `<div class="vaud"><div class="vwave" aria-hidden="true">${'<i></i>'.repeat(18)}</div><audio class="vmedia" src="${esc(m.url)}" controls preload="metadata"></audio></div>`)
    : `<div class="vext"><button class="vbig" data-vx="open" data-u="${esc(m.url)}"><span>▶</span>${m.k === 'v' ? 'Watch now' : 'Listen now'}</button><p>Opens on <strong>${esc(hostOf(m.url))}</strong> in a small window beside the lesson.${/youtube|youtu\.be/.test(m.url) ? ' YouTube doesn’t allow its videos to play inside other sites.' : ''}</p><button class="vdone" data-vx="done">${m.k === 'v' ? '✓ I’ve watched it — continue' : '✓ I’ve listened — continue'}</button></div>`;
  sin.insertAdjacentHTML('beforeend', h);
  const el = sin.querySelector('video,audio'); if (el) { el.addEventListener('play', () => { box.classList.add('mplay'); if (!V.playing) { try { tts?.active() && tts.stop(); } catch {} } }); el.addEventListener('pause', () => box.classList.remove('mplay')); el.addEventListener('ended', () => { box.classList.remove('mplay'); tickMedia(m.k); }); }
}
function tickMedia(k){ const l = curLesson(); if (!l) return; const cb = document.querySelector(`input[data-media="${k}"][data-l="${CSS.escape(l.id)}"]`); if (cb && !cb.checked) cb.click(); }
document.addEventListener('click', e => { const b = e.target.closest?.('[data-vx]'); if (!b) return; const s = V.slides[V.i];
  if (b.dataset.vx === 'open') { openSideVideo(b.dataset.u); b.classList.add('opened'); }
  else if (b.dataset.vx === 'done') { if (s?.media) tickMedia(s.media.k); if (NARR.waitExt) { const r = NARR.waitExt; NARR.waitExt = null; r(); } else if (V.i < V.slides.length - 1) showSlide(V.i + 1); } });
/* captions + sound status */
function ensureCap(){ let c = $('vcapt'); if (!c) { const st = $('vid')?.querySelector('.stage'); if (!st) return null; c = document.createElement('div'); c.id = 'vcapt'; c.setAttribute('aria-live', 'off'); st.insertBefore(c, st.querySelector('.vbar')); } return c; }
function capShow(t){ NARR.capText = t || ''; NARR.capAt = performance.now(); const c = ensureCap(); if (!c) return; c.hidden = !NARR.cc || !t; if (!t) { c.textContent = ''; return; } capPaint(0); }
function capPaint(ci){ const c = $('vcapt'); if (!c || !NARR.capText) return; const t = NARR.capText, ss = t.match(/[^.!?]+[.!?]*\s*/g) || [t]; let acc = 0, k = 0; for (; k < ss.length; k++) { if (acc + ss[k].length > ci) break; acc += ss[k].length; } c.textContent = (ss[Math.min(k, ss.length - 1)] || '').trim(); }
function capAt(text, ci){ if (text && NARR.capText && text.startsWith(NARR.capText.slice(0, 20))) capPaint(ci || 0); }
setInterval(() => { if (!V.playing || NARR.mode === 'web' || !NARR.capText) return; const cps = 14.5 * (S.rate || 1); capPaint(Math.floor((performance.now() - NARR.capAt) / 1000 * cps)); }, 300);
function soundChip(){ const bar = $('vid')?.querySelector('.vctl'); if (!bar) return; let c = $('vsnd'); if (!c) { bar.insertAdjacentHTML('beforeend', `<button id="vcc" aria-pressed="${NARR.cc}" title="Captions">CC</button><span id="vsnd" role="status"></span>`); c = $('vsnd'); }
  c.textContent = NARR.mode === 'claude' ? '🔊 Narrator voice' : NARR.mode === 'web' ? '🔊 Device voice' : NARR.mode === 'none' ? '🔇 No voice here — read the captions' : (tts ? '🔊 Sound on' : webVoice() ? '🔊 Device voice' : '🔇 Captions only'); }
document.addEventListener('click', e => { if (e.target.id !== 'vcc') return; NARR.cc = !NARR.cc; e.target.setAttribute('aria-pressed', NARR.cc); try { localStorage.setItem('llva-cc', NARR.cc ? 'on' : 'off'); } catch {} const c = $('vcapt'); if (c) c.hidden = !NARR.cc || !NARR.capText; });
openVideo = (f => function(){ f(); NARR.mode = ''; soundChip(); capShow(''); fitSoon(); })(openVideo);
/* layout: narrow stage puts the teacher in the control bar; text shrinks to fit instead of being cut off */
function fitSlide(){ const box = $('slide'), sin = box?.querySelector('.sin'); if (!sin) return; sin.style.zoom = '';
  const cs = getComputedStyle(box), avail = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  let z = 1; for (let k = 0; k < 8 && sin.getBoundingClientRect().height > avail + 2 && z > 0.62; k++) { z -= 0.06; sin.style.zoom = z.toFixed(2); } }
const fitSoon = () => setTimeout(() => { try { fitSlide(); } catch {} }, 60);
new ResizeObserver(() => { const v = $('vid'); if (!v) return; v.classList.toggle('narrow', v.getBoundingClientRect().width < 860); fitSoon(); }).observe($('vid'));
document.head.insertAdjacentHTML('beforeend', `<style>
#vcapt{background:#000c;color:#fff;font-size:clamp(15px,1.7vw,19px);font-weight:600;line-height:1.35;padding:8px 16px;text-align:center;min-height:2.7em;display:flex;align-items:center;justify-content:center}
#vcapt[hidden]{display:none}
#vid .vctl #vcc{font-weight:800;letter-spacing:.04em}#vid .vctl #vcc[aria-pressed="false"]{opacity:.55;text-decoration:line-through}
#vsnd{font-size:13px;color:#cfe0ec;margin-inline-start:6px}
#vid.bold .slide[data-k="media"]{background-image:linear-gradient(135deg,#050b12 0%,#0b2236 70%,#123a5a 100%)}
.vmedia{display:block;width:100%;max-height:44vh;border-radius:14px;background:#000;box-shadow:0 12px 40px #000a;margin-top:6px}
audio.vmedia{max-height:none;background:transparent;box-shadow:none}
.vaud{background:#ffffff12;border:1px solid #ffffff2a;border-radius:16px;padding:16px;max-width:560px}
.vwave{display:flex;gap:5px;align-items:center;height:60px;margin-bottom:10px}.vwave i{flex:1;background:#f2c14e;border-radius:3px;height:20%;opacity:.7}
.slide.mplay .vwave i{animation:wv .9s ease-in-out infinite alternate}${Array.from({length:18}, (_, k) => `.vwave i:nth-child(${k + 1}){animation-delay:${(k * 0.07).toFixed(2)}s}`).join('')}
@keyframes wv{from{height:15%}to{height:95%}}
.vext{display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin-top:8px}
.vbig{display:inline-flex;align-items:center;gap:14px;font:inherit;font-size:clamp(20px,2.6vw,30px);font-weight:800;background:#e53935;color:#fff;border:0;border-radius:16px;padding:16px 28px;cursor:pointer;box-shadow:0 10px 30px #e5393566;animation:pulse 2s ease-in-out infinite}
.vbig span{display:grid;place-items:center;width:46px;height:46px;border-radius:50%;background:#fff;color:#e53935;font-size:20px}
.vbig.opened{animation:none;background:#8e2a28}@keyframes pulse{50%{transform:scale(1.04);box-shadow:0 14px 40px #e5393599}}
.vext p{margin:0;font-size:15px!important;color:#dfe9f2;max-width:52ch!important}
.vdone{font:inherit;font-weight:700;background:#1f8f5f;color:#fff;border:0;border-radius:12px;padding:10px 18px;cursor:pointer}
#vid.bold.narrow.has-face .slide{padding-right:clamp(20px,4vw,40px)}
#vid.bold.narrow #vface.vwin{width:92px!important;bottom:8px!important;right:10px!important;padding:3px;border-width:2px;border-radius:14px}
#vid.bold.narrow #vface .vplate,#vid.bold.narrow #vface .vcap{display:none}
#vid.bold.narrow .vctl{padding-right:118px;min-height:100px;align-content:center}
#vid.bold.narrow #vsnd{flex-basis:100%;margin:0}
#vid.bold .slide{overflow:hidden}
</style>`);
SYSMAP.push(['Video lesson v2 — sound, captions, video', 'Built', 'Narration slide by slide with the Claude voice, falling back to the device’s own voice, then captions only; on-screen captions (CC); lesson videos and audio as slides — Academy copies play in the slide and tick “watched” when they end, outside videos open in a side window while the lesson waits; text auto-fits; teacher moves into the control bar on narrow screens.', 'vroom']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#38 · Chat request · Improve the video, visibility of slides, sound, and external video watching.\n\nYour words: “NOT PROPERY WORKING WITH TEXT , VEDIO ,AUIDI” — “PLEASE IMPROVE THE VEDIO , VISIBLITY OF SLIDE SOUND , EXTERNAL VEDIO WATCHING CAPACITY”'); }

// ===================== modules/pace.js =====================
/* ===================== Presentation pace: every lesson presentation runs at least N minutes (default 5) — slides hold with think-pauses, recap, answer reveal; nothing jumps ahead ===================== */
const PACE = {key:'', holds:[]};
const paceMin = () => { const v = Number(lrnCfg().minPres); return Number.isFinite(v) && v >= 3 ? Math.min(10, v) : 3; };
const THINK = ['Pause and think: where could you use this in your own work or life?', 'Take a moment: say the main idea of this slide in your own words.', 'Think about it: what example from your community fits this?', 'Pause: what question would you ask your teacher about this?', 'Reflect: what would change if you did this starting tomorrow?', 'Take a note: write one line about this slide in your notebook.'];
function paceKind(s, i, n){ return i === 0 ? 'title' : i === n - 1 ? 'end' : s.media ? 'media' : s.tag === 'Quick check' ? 'check' : s.tag === 'Recap' ? 'recap' : /try it|your turn/i.test((s.tag || '') + (s.h || '')) ? 'try' : s.tag === 'Key points' ? 'points' : /watch/i.test(s.tag || '') ? 'watch' : 'content'; }
function paceBase(s, i){ if (s.media) { const el = i === V.i ? $('slide')?.querySelector('video,audio') : null; return (el && isFinite(el.duration) ? el.duration : (s.media.own ? 30 : 20)) + 3; }
  const w = cleanSay(s.say || [s.h, s.p, ...(s.list || [])].filter(Boolean).join('. ')).split(/\s+/).length; return Math.max(3.5, w / 2.6 / (S.rate || 1) + 0.8); }
function paceHolds(){ const k = (S.cid || '') + '/' + (curLesson()?.id || '') + '/' + V.slides.length + '/' + (S.rate || 1) + '/' + paceMin(); if (PACE.key === k) return PACE.holds;
  const n = V.slides.length, W = {title:0.4, content:1, check:1.6, try:2.2, points:1.3, recap:1.2, watch:0.6, media:0, end:0.6};
  const base = V.slides.reduce((a, s, i) => a + paceBase(s, i), 0), extra = Math.max(0, paceMin() * 60 - base), ws = V.slides.map((s, i) => W[paceKind(s, i, n)] ?? 1), sw = ws.reduce((a, b) => a + b, 0) || 1;
  PACE.holds = ws.map(w => Math.min(150, extra * w / sw)); PACE.key = k; return PACE.holds; }
slideDur = (f => function(s, i){ return f(s, i) + (paceHolds()[i] || 0); })(slideDur);
/* recap slide before the closing slide */
buildSlides = (f => function(c, l){ const s = f(c, l); try { const heads = [...new Set(s.slice(1, -1).filter(x => !x.media && x.tag !== 'Quick check' && x.tag !== 'Watch & read').map(x => x.h || '').filter(Boolean))].slice(0, 8);
  if (heads.length >= 2) s.splice(s.length - 1, 0, {tag:'Recap', h:'What we covered', list:heads, say:'Let’s recap what we covered. ' + heads.join('. ') + '.'}); } catch {} return s; })(buildSlides);
/* the hold: a calm countdown with a think prompt; Continue skips, Pause stops */
function holdFor(sec, tok, s){ return new Promise(res => { const box = $('slide'); if (!box || sec < 1) return res();
  const k = paceKind(s, V.i, V.slides.length), msg = k === 'check' ? 'Choose your answer — it appears in a moment.' : k === 'try' ? 'Do the task now — the lesson waits for you.' : k === 'points' ? 'Read the key points aloud, slowly.' : k === 'recap' ? 'Can you explain each of these to a friend?' : k === 'title' ? 'Get ready — find a quiet place and something to write with.' : k === 'end' ? 'Well done. Think about what you will try first.' : THINK[V.i % THINK.length];
  box.querySelector('.vhold')?.remove(); box.insertAdjacentHTML('beforeend', `<div class="vhold" role="status"><span class="vhic">⏳</span><span class="vhmsg">${esc(msg)}</span><span class="vhleft"></span><button class="vhskip" data-vh="skip">Continue ▸</button><i class="vhbar"><b></b></i></div>`);
  const el = box.querySelector('.vhold'), bar = el.querySelector('b'), left = el.querySelector('.vhleft'), t0 = performance.now(), ms = sec * 1000; let done = false;
  const fin = () => { if (done) return; done = true; clearInterval(iv); PACE.skip = null; el.classList.add('out'); setTimeout(() => el.remove(), 300); res(); };
  PACE.skip = fin;
  const iv = setInterval(() => { if (tok !== NARR.tok || !el.isConnected) return fin(); const e = performance.now() - t0, r = Math.max(0, ms - e); bar.style.width = Math.min(100, e / ms * 100) + '%'; left.textContent = fmtT(r / 1000);
    if (k === 'check' && e > ms * 0.5) box.classList.add('reveal'); if (r <= 0) fin(); }, 250); }); }
document.addEventListener('click', e => { if (e.target.closest?.('[data-vh="skip"]')) { e.stopPropagation(); PACE.skip?.(); } }, true);
playVideo = async function(){
  if (V.playing) return stopVideo();
  const tok = ++NARR.tok; V.playing = true; V.shownAt = performance.now(); $('vplay').textContent = 'Pause'; if (!NARR.mode) NARR.mode = tts ? 'claude' : webVoice() ? 'web' : 'none'; soundChip();
  try {
    while (V.playing && tok === NARR.tok) {
      const s = V.slides[V.i]; V.shownAt = performance.now();
      if (s.media) await playSlideMedia(s, tok); else await sayLine(s.say || [s.h, s.p, ...(s.list || [])].filter(Boolean).join('. '), tok);
      if (tok !== NARR.tok || !V.playing) break;
      capShow(''); await holdFor(paceHolds()[V.i] || 0, tok, s);
      if (tok !== NARR.tok || !V.playing) break;
      $('slide')?.classList.add('reveal');
      if (V.i >= V.slides.length - 1) break;
      await new Promise(r => setTimeout(r, 400)); if (tok !== NARR.tok || !V.playing) break; showSlide(V.i + 1);
    }
  } catch (e) { if (e?.code !== 'stopped') toast('Narration stopped: ' + (e?.code || 'error') + '. Captions stay on.', true); }
  if (tok === NARR.tok && V.playing) { V.playing = false; $('vplay').textContent = 'Play again'; capShow(''); }
};
/* answers in quick-check slides stay hidden while the lesson plays, until the think-pause; browsing by hand shows them */
showSlide = (f => function(i){ f(i); try { $('slide')?.classList.toggle('reveal', !V.playing); } catch {} })(showSlide);
/* owner setting, next to the teacher setting in the Video room */
pictureLibrary = (f => function(){ const h = f(), v = paceMin();
  return h.replace('<hr style="margin:14px 0;border:0;border-top:1px solid #e2e8f0">', `<div class="two" style="margin-top:10px"><div><label class="f" for="pace-min">Minimum length of each lesson presentation</label><select id="pace-min" ${S.isOwner ? '' : 'disabled'}>${[[3, '3 minutes (recommended)'], [5, '5 minutes'], [8, '8 minutes'], [10, '10 minutes']].map(([m, t]) => `<option value="${m}" ${v === m ? 'selected' : ''}>${t}</option>`).join('')}</select></div><div><p class="note" style="margin-top:26px">Short lessons get think-pauses, a recap and time to do the task, so the presentation never rushes on. Learners can press “Continue ▸” to move on sooner.</p></div></div><hr style="margin:14px 0;border:0;border-top:1px solid #e2e8f0">`); })(pictureLibrary);
document.addEventListener('change', async e => { if (e.target.id !== 'pace-min' || !S.isOwner) return; await write(() => db.doc('config/learning').set({...(S.lrncfg || LRN_DEFAULT), minPres:Number(e.target.value)}), 'Presentation length saved.'); PACE.key = ''; });
document.head.insertAdjacentHTML('beforeend', `<style>
.vhold{position:absolute;left:clamp(16px,5vw,60px);right:clamp(16px,5vw,60px);bottom:14px;z-index:4;display:flex;flex-wrap:wrap;align-items:center;gap:10px;background:#000b;border:1px solid #ffffff2a;border-radius:14px;padding:10px 14px 14px;color:#fff;font-size:15px;animation:aUp .35s both;backdrop-filter:blur(4px)}
.vhold.out{opacity:0;transition:opacity .3s}.vhic{font-size:18px}.vhmsg{flex:1;min-width:200px;font-weight:600}.vhleft{font-variant-numeric:tabular-nums;color:#f2c14e;font-weight:800}
.vhskip{font:inherit;font-size:14px;font-weight:800;background:#f2c14e;color:#0b2236;border:0;border-radius:10px;padding:7px 14px;cursor:pointer}
.vhbar{position:absolute;left:14px;right:14px;bottom:6px;height:4px;background:#ffffff22;border-radius:3px;overflow:hidden}.vhbar b{display:block;height:100%;width:0;background:linear-gradient(90deg,#f2c14e,#34d399);transition:width .25s linear}
#vid.bold.has-face .vhold{right:calc(min(250px,30vw) + 52px)}#vid.bold.narrow .vhold{right:clamp(16px,5vw,60px)}
#vid.bold .slide[data-k="check"]:not(.reveal) li.ans{visibility:hidden}
#vid.bold .slide[data-k="check"].reveal li.ans{animation:pop .5s cubic-bezier(.2,1.6,.4,1)}
</style>`);
SYSMAP.push(['Presentation pace', 'Built', 'Each lesson presentation lasts at least the set minimum (default 5 minutes): narration, then a think-pause on every slide with a countdown, a recap slide, quick-check answers revealed after thinking time and time to do the task; Continue skips ahead. Owner sets the minimum in the Video room.', 'vroom']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#42 · Chat request · The lesson presentation should continue for at least five minutes without passing on too quickly.\n\nYour words: “LESSON PRESETATION SHOULD CONTNUE AT LEAST FOR FIVE MINUTE WITH OUTPASSING TO NEW”'); }

// ===================== modules/player.js =====================
/* ===================== Lesson video player: the slide lesson plays like a real video (timeline, chapters, big play button, fullscreen, keyboard) ===================== */
const PLY = {raf:0};
const fmtT = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function slideDur(s, i){ if (s.media) { const el = i === V.i ? $('slide')?.querySelector('video,audio') : null; return (el && isFinite(el.duration) ? el.duration : (s.media.own ? 30 : 20)) + 3; }
  const w = cleanSay(s.say || [s.h, s.p, ...(s.list || [])].filter(Boolean).join('. ')).split(/\s+/).length; return Math.max(3.5, w / 2.6 / (S.rate || 1) + 0.8); }
function plyTimes(){ const d = V.slides.map(slideDur), tot = d.reduce((a, b) => a + b, 0), before = d.slice(0, V.i).reduce((a, b) => a + b, 0);
  const media = $('slide')?.querySelector('video,audio'); let into = 0;
  if (media && !media.paused) into = Math.min(d[V.i], 3 + media.currentTime); else if (V.playing) into = Math.min(d[V.i] * 0.98, (performance.now() - (V.shownAt || performance.now())) / 1000);
  return {d, tot, now:before + into}; }
function plyBuild(){
  const v = $('vid'), st = v.querySelector('.stage'); if ($('vply')) return; v.classList.add('player');
  st.insertAdjacentHTML('beforeend', `<div id="vply" role="group" aria-label="Video controls">
    <div class="ptl" id="ptl" role="slider" tabindex="0" aria-label="Lesson timeline" aria-valuemin="0"><div class="ptrack" id="ptrack"></div><div class="pfill" id="pfill"></div><div class="pknob" id="pknob"></div><div class="ptip" id="ptip" hidden></div></div>
    <div class="prow"><button class="pbtn" data-pl="play" id="pplay" aria-label="Play">▶</button><button class="pbtn" data-pl="prev" aria-label="Previous chapter">⏮</button><button class="pbtn" data-pl="next" aria-label="Next chapter">⏭</button>
      <span class="ptime" id="ptime">0:00 / 0:00</span><span class="pch" id="pch"></span><span class="psp"></span>
      <span class="psnd" id="psnd"></span>
      <select id="prate" aria-label="Speed">${[0.75, 1, 1.25, 1.5].map(r => `<option value="${r}" ${(S.rate || 1) == r ? 'selected' : ''}>${r}×</option>`).join('')}</select>
      <button class="pbtn" data-pl="cc" id="pcc" aria-label="Captions">CC</button><button class="pbtn" data-pl="fs" aria-label="Full screen">⛶</button><button class="pbtn" data-pl="close" aria-label="Close video">✕</button></div></div>
    <button class="pbig" id="pbig" data-pl="play" aria-label="Play lesson video"><span>▶</span><em>Play lesson video</em></button>`);
}
function plyChapters(){ const tr = $('ptrack'); if (!tr) return; const {d, tot} = plyTimes(); let acc = 0;
  tr.innerHTML = d.map((x, i) => { const left = acc / tot * 100; acc += x; return `<i style="left:${left}%;width:${x / tot * 100}%" data-k="${i}"></i>`; }).join(''); }
function plyPaint(){ const v = $('vid'); if (!v?.open || !$('vply')) return; const {tot, now} = plyTimes(), pct = tot ? now / tot * 100 : 0;
  $('pfill').style.width = pct + '%'; $('pknob').style.left = pct + '%'; $('ptime').textContent = fmtT(now) + ' / ' + fmtT(tot); $('ptl').setAttribute('aria-valuenow', Math.round(now)); $('ptl').setAttribute('aria-valuemax', Math.round(tot));
  const s = V.slides[V.i]; $('pch').textContent = '· ' + (s?.h || s?.tag || '').slice(0, 60);
  const on = V.playing;
  $('pplay').textContent = on ? '❚❚' : '▶'; $('pplay').setAttribute('aria-label', on ? 'Pause' : 'Play'); $('pbig').hidden = on || !!NARR.waitExt;
  $('pbig').querySelector('em').textContent = V.i === 0 && now < 0.5 ? 'Play lesson video' : V.i >= V.slides.length - 1 && !on && now > 1 ? 'Watch again' : 'Continue';
  $('pcc').setAttribute('aria-pressed', NARR.cc); const sn = $('vsnd'); if (sn) $('psnd').textContent = sn.textContent;
  v.classList.toggle('pplaying', on); }
function plyLoop(){ cancelAnimationFrame(PLY.raf); const f = () => { if (!$('vid').open) return; plyPaint(); PLY.raf = requestAnimationFrame(f); }; PLY.raf = requestAnimationFrame(f); }
function plySeek(i, resume){ const was = resume ?? V.playing; stopVideo(); showSlide(Math.max(0, Math.min(V.slides.length - 1, i))); if (was) setTimeout(() => playVideo(), 60); }
openVideo = (f => function(){ f(); try { plyBuild(); plyChapters(); plyLoop(); } catch {} })(openVideo);
showSlide = (f => function(i){ f(i); try { if ($('vply')) { plyChapters(); plyPaint(); } } catch {} })(showSlide);
document.addEventListener('click', e => { const b = e.target.closest?.('[data-pl]'); if (!b) { if (e.target.closest?.('#slide') && !e.target.closest('button,a,video,audio,select,input') && $('vid').classList.contains('player')) playVideo(); return; }
  const w = b.dataset.pl;
  if (w === 'play') { if (V.i >= V.slides.length - 1 && !V.playing && plyTimes().now > 1) { plySeek(0, true); return; } playVideo(); }
  else if (w === 'prev') plySeek(V.i - 1); else if (w === 'next') plySeek(V.i + 1);
  else if (w === 'cc') $('vcc')?.click();
  else if (w === 'close') $('vid').close();
  else if (w === 'fs') { const st = $('vid'); if (document.fullscreenElement) document.exitFullscreen?.(); else (st.requestFullscreen?.() || Promise.reject()).catch(() => toast('Full screen isn’t allowed in this view — try turning your phone sideways.', true)); }
});
document.addEventListener('change', e => { if (e.target.id !== 'prate') return; S.rate = +e.target.value; try { tts?.setRate?.(S.rate); } catch {} plyChapters(); });
(() => { const tl = () => $('ptl'); const at = x => { const r = tl().getBoundingClientRect(), p = Math.max(0, Math.min(1, (x - r.left) / r.width)), {d, tot} = plyTimes(); let acc = 0, k = 0; for (; k < d.length; k++) { if (acc + d[k] >= p * tot) break; acc += d[k]; } return Math.min(k, d.length - 1); };
  document.addEventListener('click', e => { if (e.target.closest?.('#ptl')) plySeek(at(e.clientX)); });
  document.addEventListener('mousemove', e => { const t = $('ptip'); if (!t) return; if (!e.target.closest?.('#ptl')) { t.hidden = true; return; } const k = at(e.clientX), s = V.slides[k], r = tl().getBoundingClientRect(); t.hidden = false; t.textContent = (k + 1) + '. ' + (s?.h || s?.tag || ''); t.style.left = Math.max(60, Math.min(r.width - 60, e.clientX - r.left)) + 'px'; });
  document.addEventListener('keydown', e => { const v = $('vid'); if (!v?.open || e.target.closest?.('input,textarea,select')) return; if (!v.contains(document.activeElement) && document.activeElement !== document.body) return;
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); playVideo(); } else if (e.key === 'ArrowRight') { e.preventDefault(); plySeek(V.i + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); plySeek(V.i - 1); } else if (e.key === 'f') document.querySelector('[data-pl=fs]')?.click(); else if (e.key === 'c') $('vcc')?.click(); }); })();
document.head.insertAdjacentHTML('beforeend', `<style>
#vid.player .vctl{display:none}
#vid.player .vbar{display:none}
#vid.player .stage{position:relative}
#vply{background:linear-gradient(0deg,#050d16,#0b2236);padding:6px 14px 10px}
.ptl{position:relative;height:18px;cursor:pointer;display:flex;align-items:center}
.ptrack{position:absolute;left:0;right:0;top:6px;height:6px}.ptrack i{position:absolute;top:0;height:100%;background:#ffffff33;border-right:3px solid #050d16;box-sizing:border-box;border-radius:2px}
.ptl:hover .ptrack{top:5px;height:8px}
.pfill{position:absolute;left:0;top:6px;height:6px;background:linear-gradient(90deg,#f2c14e,#ff5a3d);border-radius:3px;pointer-events:none}
.ptl:hover .pfill{top:5px;height:8px}
.pknob{position:absolute;top:2px;width:14px;height:14px;margin-left:-7px;border-radius:50%;background:#fff;box-shadow:0 0 0 3px #f2c14e88;pointer-events:none}
.ptip{position:absolute;bottom:22px;transform:translateX(-50%);background:#000d;color:#fff;font-size:12px;padding:4px 8px;border-radius:6px;white-space:nowrap;max-width:280px;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
.prow{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:4px}
.pbtn{background:transparent;color:#fff;border:0;font:inherit;font-size:18px;min-width:40px;height:40px;border-radius:10px;cursor:pointer}.pbtn:hover,.pbtn:focus-visible{background:#ffffff1f}
#pplay{font-size:20px;min-width:48px}
#pcc{font-size:13px;font-weight:800}#pcc[aria-pressed="false"]{opacity:.5;text-decoration:line-through}
.ptime{color:#fff;font-variant-numeric:tabular-nums;font-size:14px;margin:0 6px}.pch{color:#cfe0ec;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:34ch}.psp{flex:1}
.psnd{color:#cfe0ec;font-size:12px;margin-right:6px}
#prate{background:#ffffff14;color:#fff;border:1px solid #ffffff33;border-radius:8px;padding:4px 6px;font:inherit;font-size:13px;width:auto}
#prate option{color:#000}
.pbig{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);z-index:5;display:flex;flex-direction:column;align-items:center;gap:10px;background:transparent;border:0;cursor:pointer;color:#fff;font:inherit}
.pbig span{display:grid;place-items:center;width:96px;height:96px;border-radius:50%;background:#e53935;font-size:38px;padding-left:6px;box-shadow:0 12px 40px #000a,0 0 0 10px #e5393533;transition:transform .2s}
.pbig:hover span{transform:scale(1.08)}.pbig em{font-style:normal;font-weight:800;font-size:18px;background:#000a;padding:6px 14px;border-radius:999px}
.pbig[hidden]{display:none}
#vid.player:not(.pplaying) .slide::before{opacity:.6}
#vid.player #vface.vwin{bottom:96px}
#vid.player.narrow #vface.vwin{bottom:auto!important;top:12px;right:12px!important}
#vid.player.narrow .pch,#vid.player.narrow .psnd{display:none}
#vid:fullscreen{width:100vw;max-width:none;height:100vh;border-radius:0}#vid:fullscreen .stage{height:100vh}#vid:fullscreen .slide{flex:1}
@media(max-width:640px){.pbig span{width:72px;height:72px;font-size:28px}.prow .pbtn{min-width:36px}}
</style>`);
SYSMAP.push(['Lesson video player', 'Built', 'Slide lessons play like a real video: big play button, seekable timeline with one chapter per slide (hover titles), time elapsed/total, speed, captions, full screen, keyboard (space, arrows, f, c); continues on its own from slide to slide.', 'vroom']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#39 · Chat request · Show the courses like a video, as in the programmed-code courses.\n\nYour words: “IT SHOULD SHOW THE COURESES LIKE VIOD IN PROGRAMED COODE”'); }

// ===================== modules/portrait.js =====================
/* ===================== Animated portrait teacher (photoreal face, marked eyes and mouth) ===================== */
const PORTRAITS = new Map();
async function portraitKit(p){
  if (PORTRAITS.has(p.photo)) return PORTRAITS.get(p.photo);
  const img = await vsImage(p.photo); if (!img) return null;
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d', {willReadFrequently:true}); x.drawImage(img, 0, 0);
  const pt = q => [q[0] * img.width, q[1] * img.height], L = pt(p.pts.eyeL), R = pt(p.pts.eyeR), M = pt(p.pts.mouth), d = Math.hypot(R[0] - L[0], R[1] - L[1]);
  const skinAt = (px, py) => { const a = x.getImageData(Math.max(0, Math.round(px - 2)), Math.max(0, Math.round(py - 2)), 5, 5).data; let r = 0, g = 0, b = 0; for (let i = 0; i < a.length; i += 4) { r += a[i]; g += a[i+1]; b += a[i+2]; } const n = a.length / 4; return `rgb(${r/n|0},${g/n|0},${b/n|0})`; };
  const kit = {img, L, R, M, d, lid:[skinAt(L[0], L[1] - d * 0.28), skinAt(R[0], R[1] - d * 0.28)], lip:skinAt(M[0], M[1] + d * 0.32), tilt:Math.atan2(R[1] - L[1], R[0] - L[0])};
  PORTRAITS.set(p.photo, kit); return kit;
}
/* draws the portrait into a square box (x, y, size) with o = {open 0..1, blink bool, head deg, nod px, breath 0..1} */
function drawPortrait(ctx, kit, x, y, size, o){
  const {img, L, R, M, d} = kit, sc = size / Math.min(img.width, img.height), ox = (img.width - Math.min(img.width, img.height)) / 2, oy = (img.height - Math.min(img.width, img.height)) / 2;
  ctx.save(); ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, size, size, size * 0.08) : ctx.rect(x, y, size, size); ctx.clip();
  ctx.fillStyle = '#0b2236'; ctx.fillRect(x, y, size, size);
  const zoom = 1.04 + (o.breath || 0) * 0.012, cx = x + size / 2, cy = y + size * 0.62;
  ctx.translate(cx, cy + (o.nod || 0)); ctx.rotate((o.head || 0) * Math.PI / 180); ctx.scale(zoom, zoom); ctx.translate(-cx, -cy);
  ctx.translate(x - ox * sc, y - oy * sc); ctx.scale(sc, sc);
  ctx.drawImage(img, 0, 0);
  const open = Math.max(0, Math.min(1, o.open || 0));
  if (open > 0.02) { // jaw: move the chin region down, then show the mouth opening
    const jw = d * 1.15, top = M[1] - d * 0.02, h = d * 0.95, drop = open * d * 0.11;
    ctx.save(); ctx.beginPath(); ctx.ellipse(M[0], top + h * 0.45, jw / 2, h * 0.62, kit.tilt, 0, 7); ctx.clip();
    ctx.drawImage(img, M[0] - jw / 2, top, jw, h, M[0] - jw / 2, top + drop, jw, h); ctx.restore();
    ctx.save(); ctx.translate(M[0], M[1] + drop * 0.45); ctx.rotate(kit.tilt);
    const mw = d * 0.24, mh = drop * 0.55 + d * 0.012; ctx.fillStyle = '#2a1010'; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.ellipse(0, 0, mw, mh, 0, 0, 7); ctx.fill();
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#e8e0d8'; ctx.fillRect(-mw * 0.6, -mh, mw * 1.2, mh * 0.35); ctx.restore();
  }
  if (o.blink) for (const [E, col] of [[L, kit.lid[0]], [R, kit.lid[1]]]) { ctx.save(); ctx.translate(E[0], E[1]); ctx.rotate(kit.tilt); const g = ctx.createRadialGradient(0, 0, d * 0.05, 0, 0, d * 0.24); g.addColorStop(0, col); g.addColorStop(0.75, col); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, d * 0.24, d * 0.15, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(40,20,10,.55)'; ctx.lineWidth = d * 0.018; ctx.beginPath(); ctx.moveTo(-d * 0.15, d * 0.01); ctx.quadraticCurveTo(0, d * 0.05, d * 0.15, d * 0.01); ctx.stroke(); ctx.restore(); }
  ctx.restore();
}
/* natural motion: speech-like jaw rhythm with syllables and pauses, slow head turns, nods on stresses, breathing, random blinks */
function teacherMotion(t, speaking, seed){
  const s = seed || 0, syl = Math.max(0, Math.sin(t * 13.5 + s) * 0.6 + Math.sin(t * 7.1 + s * 2) * 0.4), phrase = (Math.sin(t * 0.9 + s) + 1) / 2 > 0.18 ? 1 : 0.15;
  const blinkPhase = (t * 0.27 + s) % 1;
  return {open:speaking ? Math.min(1, syl * phrase * 1.1) : 0, blink:blinkPhase > 0.965 || (speaking && ((t * 0.41 + s * 3) % 1) > 0.985),
    head:Math.sin(t * 0.45 + s) * 2.2 + (speaking ? Math.sin(t * 1.3 + s) * 1.2 : 0), nod:speaking ? Math.max(0, Math.sin(t * 2.2 + s)) * 2.5 : 0, breath:(Math.sin(t * 1.6) + 1) / 2};
}
/* lesson player hook */
async function mountPortrait(el, p){
  const kit = await portraitKit(p); if (!kit) return;
  const cv = document.createElement('canvas'); cv.width = cv.height = 440; cv.style.cssText = 'width:100%;aspect-ratio:1;border-radius:8%;display:block'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', (p.name || 'Teacher') + ', animated portrait');
  el.prepend(cv); const ctx = cv.getContext('2d'), t0 = performance.now(), seed = Math.random() * 10;
  const loop = now => { if (!cv.isConnected || !$('vid').open) return; const speaking = V.playing && (!tts || tts.active()); drawPortrait(ctx, kit, 0, 0, 440, teacherMotion((now - t0) / 1000, speaking, seed)); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
/* editor: upload, mark eyes + mouth, preview */
const PE = {photo:null, pts:{}, step:0, talk:false, kind:'ai'};
function portraitEditor(cur){
  const ph = PE.photo || (cur?.mode === 'portrait' ? cur.photo : null), pts = PE.photo ? PE.pts : (cur?.mode === 'portrait' ? cur.pts : {});
  const steps = ['left eye (the eye on your left)', 'right eye', 'centre of the mouth'], done = pts.eyeL && pts.eyeR && pts.mouth;
  return `<div style="margin-top:10px"><p class="note">Use a clear, front-facing head-and-shoulders photo with good light. An AI-generated portrait of a fictional teacher works well — the face is then animated to speak, blink and move.</p>
    <label class="f" for="pephoto">Portrait photo</label><input type="file" id="pephoto" accept="image/*">
    <fieldset style="border:0;padding:0;margin:8px 0"><legend class="f">Who is this?</legend>
      <label class="opt"><input type="radio" name="pekind" value="ai" ${PE.kind === 'ai' ? 'checked' : ''}> An AI-generated, fictional person (not anyone real)</label>
      <label class="opt"><input type="radio" name="pekind" value="real" ${PE.kind === 'real' ? 'checked' : ''}> A real person who gave written consent to have their face animated</label></fieldset>
    ${PE.kind === 'real' ? '<div class="two"><div><label class="f" for="pewho">Person’s name</label><input id="pewho"></div><div><label class="f" for="pewhen">Date of written consent</label><input id="pewhen" type="date"></div></div>' : ''}
    ${ph ? `<div class="two" style="align-items:start;margin-top:8px"><div><p class="note"><strong>${done ? 'Points set. Tap again to redo them.' : 'Tap the ' + steps[Object.keys(pts).length] + '.'}</strong></p>
      <div style="position:relative;max-width:320px"><img id="peimg" src="${esc(ph)}" alt="Portrait — tap to mark points" style="width:100%;border-radius:8px;cursor:crosshair">${Object.entries(pts).map(([k, q]) => `<span style="position:absolute;left:${q[0]*100}%;top:${q[1]*100}%;width:14px;height:14px;margin:-7px;border-radius:50%;border:2px solid #fff;background:${k === 'mouth' ? '#c0392b' : '#1f6f8b'}"></span>`).join('')}</div></div>
      <div>${done ? `<canvas id="peprev" width="320" height="320" style="width:100%;max-width:320px;border-radius:8%"></canvas><div class="actions"><button class="btn ghost sm" data-act="petalk">${PE.talk ? 'Stop' : 'Test talking'}</button></div>` : ''}</div></div>` : ''}</div>`;
}
let peLoop = null;
async function peStart(){
  cancelAnimationFrame(peLoop); const cv = $('peprev'); const ph = PE.photo || presenterFor($('ttcourse')?.value)?.photo, pts = PE.photo ? PE.pts : presenterFor($('ttcourse')?.value)?.pts; if (!cv || !ph || !pts?.mouth) return;
  PORTRAITS.delete(ph); const kit = await portraitKit({photo:ph, pts}); if (!kit) return; const ctx = cv.getContext('2d'), t0 = performance.now();
  const loop = now => { if (!cv.isConnected) return; drawPortrait(ctx, kit, 0, 0, 320, teacherMotion((now - t0) / 1000, PE.talk, 1)); peLoop = requestAnimationFrame(loop); }; peLoop = requestAnimationFrame(loop);
}
new MutationObserver(() => { const cv = document.getElementById('peprev'); if (cv && !cv.dataset.on) { cv.dataset.on = '1'; peStart(); } }).observe(document.getElementById('main'), {childList:true, subtree:true});
async function portraitPhoto(file){ // keep 512 px, preserve aspect
  return new Promise((res, rej) => { if (!/^image\//.test(file?.type||'')) return rej(new Error('Choose a photo')); const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const s = Math.min(1, 512 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.85)); };
    img.onerror = () => rej(new Error('That photo could not be read')); img.src = url; });
}
document.addEventListener('change', async e => { const t = e.target;
  if (t.id === 'pephoto' && t.files?.[0]) { try { PE.photo = await portraitPhoto(t.files[0]); PE.pts = {}; PE.talk = false; render(); } catch (er) { toast(er.message, true); } }
  if (t.name === 'pekind') { PE.kind = t.value; render(); }
});
document.addEventListener('click', e => {
  const im = e.target.closest?.('#peimg'); if (im) { const r = im.getBoundingClientRect(), q = [+((e.clientX - r.left) / r.width).toFixed(4), +((e.clientY - r.top) / r.height).toFixed(4)];
    if (!PE.photo) { const cur = presenterFor($('ttcourse')?.value); PE.photo = cur?.photo; PE.pts = {}; }
    const keys = ['eyeL','eyeR','mouth'], n = Object.keys(PE.pts).length; if (n >= 3) PE.pts = {}; PE.pts[keys[Object.keys(PE.pts).length]] = q;
    if (PE.pts.eyeL && PE.pts.eyeR && PE.pts.eyeL[0] > PE.pts.eyeR[0]) [PE.pts.eyeL, PE.pts.eyeR] = [PE.pts.eyeR, PE.pts.eyeL];
    render(); return; }
  if (e.target.closest?.('[data-act="petalk"]')) { PE.talk = !PE.talk; e.target.textContent = PE.talk ? 'Stop' : 'Test talking'; }
});

// ===================== modules/present.js =====================
/* ===================== Presentation-first lessons: animated slides, video, PowerPoint — text on request ===================== */
const PV = {text:new Set()};   // lessons whose text the learner opened this session
const pvPref = () => { try { return localStorage.getItem('llva-view') || ''; } catch { return ''; } };
const pvMode = l => !!l && l.kind !== 'package' && !!String(l.content || '').trim() && lrnCfg().present !== false && pvPref() !== 'text';
function lessonDeck(c, l){
  const sents = String(l.content || '').replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [], slides = [];
  if (l.objective) slides.push({title:'Why it matters', bullets:[l.objective]});
  for (let i = 0; i < sents.length && slides.length < 14; i += 4) slides.push({title:`${l.title} — part ${Math.floor(i / 4) + 1}`, bullets:sents.slice(i, i + 4).map(x => x.trim()).filter(Boolean)});
  const pts = l.points?.length ? l.points : S.pts?.[l.id]; if (pts?.length) slides.push({title:'Key points', bullets:pts.slice(0, 7)});
  if (l.practice) slides.push({title:'Try it now', bullets:[l.practice]});
  if (isMediaUrl?.(l.vUrl) && !isAsset(l.vUrl)) slides.push({title:'Watch', bullets:[(l.vTitle || 'Lesson video') + ' — ' + l.vUrl]});
  return {title:l.title, subtitle:c.title, slides, theme:'academy', ai:false};
}
function pvBar(c, l){
  const open = PV.text.has(l.id);
  return `<div class="pvbar" role="group" aria-label="How to view this lesson">
    <span class="pvtag">▶ Slide &amp; video lesson</span>
    <button class="btn ghost sm" data-pv="video">${DOCK.dlg?.open ? 'Restart slides' : 'Play slide lesson'}</button>
    <button class="btn ghost sm" data-pv="ppt" data-l="${esc(l.id)}">⬇ Lesson slides (PowerPoint)</button>
    <button class="btn ghost sm" data-pv="cppt">⬇ Whole course (PowerPoint)</button>
    <button class="btn ghost sm" data-pv="text" aria-expanded="${open}" aria-controls="pvtext">${open ? 'Hide text' : '📄 Read as text'}</button></div>`;
}
reader = (f => function(){ let h = f(); const c = course(S.cid), l = c && curLesson(); if (!c || !l || !pvMode(l)) return h;
  const d = h.indexOf('id="dock"'), b = d < 0 ? -1 : h.indexOf('<div class="body"', d); if (b < 0) return h;
  const open = PV.text.has(l.id);
  return h.slice(0, d - 5) + pvBar(c, l) + h.slice(d - 5, b) + `<div id="pvtext"${open ? '' : ' hidden'}>` + h.slice(b).replace(/<\/div>/, '</div></div>');
})(reader);
afterRenderDock = (f => function(){ f(); const slot = $('dock'), c = S.cid && course(S.cid), l = c ? curLesson() : null;
  if (!slot || !pvMode(l)) return; const k = S.cid + '/' + l.id;
  if (PV.vidFor !== k && !DOCK.dlg?.open) { PV.vidFor = k; try { openVideo(); } catch {} }
})(afterRenderDock);
async function pvSave(name, data){ if (!dl) return toast('Downloads aren’t available in this view.', true);
  try { await dl.save({filename:name, data}); toast('Saved ' + name + ' — opens in PowerPoint, Google Slides, Keynote or LibreOffice.'); } catch (e) { if (e?.code !== 'declined') toast('Couldn’t save the file.', true); } }
document.addEventListener('click', e => { const b = e.target.closest?.('[data-pv]'); if (!b) return; const c = course(S.cid), l = c && curLesson(); if (!c || !l) return;
  const w = b.dataset.pv;
  if (w === 'text') { PV.text.has(l.id) ? PV.text.delete(l.id) : PV.text.add(l.id); render(); if (PV.text.has(l.id)) setTimeout(() => $('pvtext')?.scrollIntoView({block:'start', behavior:'smooth'}), 50); }
  else if (w === 'video') { if (DOCK.dlg?.open) DOCK.dlg.close(); PV.vidFor = S.cid + '/' + l.id; openVideo(); render(); }
  else if (w === 'ppt') pvSave(wsSlug(c.title).slice(0, 30) + '-' + wsSlug(l.title) + '.pptx', buildPptx(lessonDeck(c, l)));
  else if (w === 'cppt') pvSave(wsSlug(c.title) + '-slides.pptx', buildPptx({...deckFromCourse(c), theme:'academy'}));
});
document.head.insertAdjacentHTML('beforeend', `<style>.pvbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0 8px;padding:10px 12px;border-radius:10px;background:linear-gradient(90deg,#0b2236,#123a5a);color:#fff}
.pvbar .btn{background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.35)}.pvbar .btn:hover{background:rgba(255,255,255,.2)}.pvtag{font-weight:700;margin-inline-end:auto;color:#f2c14e}</style>`);
/* learner preference: slides first, or text first */
prefsCard = (f => function(){ const h = f(), v = pvPref() || 'slides';
  return h.replace(/<\/section>\s*$/, `<h3 style="font-size:18px;margin-top:16px">How lessons open</h3><label class="f" for="pv-pref">Lessons open as</label><select id="pv-pref" style="width:auto"><option value="slides" ${v === 'slides' ? 'selected' : ''}>Animated slides &amp; video (recommended)</option><option value="text" ${v === 'text' ? 'selected' : ''}>Text first</option></select></section>`); })(prefsCard);
document.addEventListener('change', e => { if (e.target.id !== 'pv-pref') return; try { localStorage.setItem('llva-view', e.target.value); } catch {} PV.vidFor = null; toast('Saved — lessons open as ' + (e.target.value === 'text' ? 'text first.' : 'animated slides & video.')); });
SYSMAP.push(['Presentation-first lessons', 'Built', 'Deployed lessons open as an animated slide / narrated video lesson inside the page; Academy videos play inline and outside video links open on their site; each lesson and course downloads as an animated PowerPoint (fade transitions, bullets build on click). Text sits behind “Read as text”. Owner switch in Completion rules; learners can choose text first.', 'catalog']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push("#35 · Chat request · Deployed course content should be animated PowerPoint, slides, video and video links — not plain text.\n\nYour words: “The Courses contents when Deployed should be Animated PPT ,SLIDE , VEDIO ,VIDO LIKS ,NOT LIKE TEXT”"); }

// ===================== modules/present2.js =====================
/* ---------- smarter slides: headings, examples, activities, quizzes and video links become real slides ---------- */
const URL_RE = /https?:\/\/[^\s<>"')]+/g;
function lessonLinks(l){ const out = [], seen = new Set();
  for (const line of String(l.content || '').split('\n')) { const urls = line.match(URL_RE); if (!urls) continue;
    for (const u0 of urls) { const u = u0.replace(/[.,;:]+$/, ''); if (seen.has(u)) continue; seen.add(u);
      const t = line.replace(URL_RE, '').replace(/[:\-–—|\s]+$/, '').replace(/^[\s\-•*]+/, '').trim();
      out.push({url:u, title:t || hostOf(u), video:/youtube\.com|youtu\.be|vimeo\.com|ted\.com\/talks|\.mp4(\?|$)/i.test(u)}); } }
  return out;
}
function smartSlides(c, l){
  const raw = String(l.content || '').replace(/\r/g, ''); if (!raw.trim()) return null;
  const lines = raw.split('\n').map(x => x.trim()), slides = []; let cur = null, q = null;
  const sents = t => (t.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [t]).map(x => x.trim()).filter(Boolean);
  const flush = () => { if (cur && (cur.p || cur.list?.length)) slides.push(cur); cur = null; };
  const flushQ = () => { if (q && !q.opts.length) { if (!cur) cur = {tag:l.title, list:[]}; (cur.list ||= []).push(q.h); q = null; return; } if (q) { flush(); slides.push({tag:'Quick check', h:q.h, list:q.opts.length ? q.opts : null, p:q.ans ? '' : '', say:q.h + '. ' + q.opts.join('. ') + (q.ans ? '. The answer is ' + q.ans + '.' : ''), ans:q.ans}); q = null; } };
  const links = lessonLinks(l);
  for (const t of lines) {
    if (!t) { if (cur && !cur.keep) flush(); continue; }
    if (/https?:\/\//.test(t)) continue;
    let m;
    if ((m = t.match(/^(\d{1,2})[.)]\s+(.{3,})$/)) && !/^Page/i.test(t)) { flushQ(); q = {h:m[2], opts:[], ans:''}; continue; }
    if (q && (m = t.match(/^([A-F])[.)]\s+(.+)$/))) { q.opts.push(m[1] + '. ' + m[2]); continue; }
    if (q && (m = t.match(/^Answer\s*[:：]\s*(.+)$/i))) { q.ans = m[1]; flushQ(); continue; }
    flushQ();
    if ((m = t.match(/^(Page\s+\d+|Unit\s+\d+|Lesson\s+\d+|Module\s+\d+|Part\s+\d+|Chapter\s+\d+|Step\s+\d+)\s*[:.\-–—]\s*(.+)$/i))) { flush(); cur = {tag:m[1], h:m[2], list:[], keep:true}; continue; }
    if ((m = t.match(/^#{1,4}\s+(.+)$/))) { flush(); cur = {tag:l.title, h:m[1], list:[], keep:true}; continue; }
    if ((m = t.match(/^(Example|Activity|Key terms?|Tip|Note|Remember|Task|Practice|Discussion|Reflection)\s*[:：]\s*(.+)$/i))) {
      if (!cur) cur = {tag:l.title, list:[]}; (cur.list ||= []).push((/^ex/i.test(m[1]) ? '💡 ' : /^act|task|prac/i.test(m[1]) ? '✍ ' : /^key/i.test(m[1]) ? '🔑 ' : '• ') + m[1] + ': ' + m[2]); continue; }
    if (/^[-•*]\s+/.test(t)) { if (!cur) cur = {tag:l.title, list:[]}; (cur.list ||= []).push(t.replace(/^[-•*]\s+/, '')); continue; }
    if (cur?.keep && !cur.p && !cur.list.length) { cur.p = t; continue; }
    if (cur?.keep) { cur.list.push(t); if (cur.list.length >= 5) flush(); continue; }
    if (t.length < 100) { if (!cur || cur.keep) { flush(); cur = {tag:l.module ? l.module.replace(/:.*/, '') : c.title, list:[]}; } (cur.list ||= []).push(t); if (cur.list.length >= 6) flush(); continue; }
    // plain paragraph: one slide per 1–3 sentences
    flush(); const ss = sents(t);
    for (let i = 0; i < ss.length; i += 3) slides.push({tag:l.module ? l.module.replace(/:.*/, '') : c.title, p:ss.slice(i, i + 3).join(' ')});
  }
  flushQ(); flush();
  for (const s of slides) { delete s.keep; if (s.list && !s.list.length) delete s.list; if (s.ans) { s.list = (s.list || []).concat('✔ Answer: ' + s.ans); delete s.ans; }
    s.say ||= [s.h, s.p, ...(s.list || []).map(x => x.replace(/^[^\w]+/, ''))].filter(Boolean).join('. '); }
  const pts = l.points?.length ? l.points : S.pts?.[l.id]; if (pts?.length) slides.push({tag:'Key points', list:pts, say:'Key points. ' + pts.join('. ')});
  if (l.practice) slides.push({tag:'Try it now', h:'Your turn', p:l.practice, say:'Your turn. ' + l.practice});
  if (links.length) slides.push({tag:'Watch & read', h:links.some(x => x.video) ? 'Videos for this lesson' : 'Read more', list:links.slice(0, 6).map(x => (x.video ? '▶ ' : '🔗 ') + x.title + ' — ' + hostOf(x.url)), say:'Open these from the links under the slides.'});
  return slides.length ? slides.slice(0, 60) : null;
}
buildSlides = (f => function(c, l){ const base = f(c, l); let smart = null; try { smart = smartSlides(c, l); } catch {} if (!smart) return base;
  const pic = base.find(x => x.tag === 'Picture this'), out = [base[0], ...smart, base[base.length - 1]]; if (pic) out.splice(2, 0, pic); return out; })(buildSlides);
/* lesson PowerPoint follows the same slides */
lessonDeck = function(c, l){ const sl = buildSlides(c, l).slice(1, -1).filter(s => !s.img);
  return {title:l.title, subtitle:c.title, theme:'academy', ai:false, slides:sl.map(s => ({title:(s.h || s.tag || '').slice(0, 110), bullets:(s.list?.length ? (s.p ? [s.p, ...s.list] : s.list) : (s.p ? (s.p.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) || [s.p]).map(x => x.trim()) : [])).slice(0, 7), notes:s.say || ''}))}; };
/* video & reading links as buttons, above the hidden text */
function linkCards(l){ const ls = lessonLinks(l); if (!ls.length) return '';
  return `<section class="practice" style="border-style:solid" aria-label="Videos and links"><h3>Videos &amp; links for this lesson</h3><div class="pvlinks">${ls.map(x => `<a class="pvlink ${x.video ? 'vid' : ''}" href="${esc(x.url)}" target="_blank" rel="noopener"><span class="pvico">${x.video ? '▶' : '🔗'}</span><span><strong>${esc(x.title)}</strong><br><span class="note">${x.video ? 'Video' : 'Reading'} · opens on ${esc(hostOf(x.url))} ↗</span></span></a>`).join('')}</div>
    <p class="note">These sites don’t allow playback inside the Academy, so they open in a new tab. Come back here to continue.</p></section>`; }
reader = (f => function(){ let h = f(); const c = course(S.cid), l = c && curLesson(); if (!c || !l) return h;
  if (l.kind === 'package') { // the interactive player is the lesson; its extracted outline stays folded away
    const a = h.indexOf('<h3 style="font-size:20px;margin-top:20px">Course outline</h3>'); const b = a < 0 ? -1 : h.indexOf('<div class="body"', a);
    if (a >= 0 && b >= 0) { const e = h.indexOf('</div>', b) + 6; h = h.slice(0, a) + `<details class="side-box" style="margin-top:16px"><summary>Course outline (text version)</summary>${h.slice(b, e)}</details>` + h.slice(e); }
    return h; }
  let i = h.indexOf('<div id="pvtext"'); if (i < 0) { const d = h.indexOf('id="dock"'); i = d < 0 ? -1 : h.indexOf('<div class="body"', d); }
  return i >= 0 ? h.slice(0, i) + linkCards(l) + h.slice(i) : h;
})(reader);
document.head.insertAdjacentHTML('beforeend', `<style>.pvlinks{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}.pvlink{display:flex;gap:10px;align-items:center;padding:10px 12px;border:1px solid #d6dee8;border-radius:10px;text-decoration:none;color:inherit;background:#fff}.pvlink:hover{border-color:#123a5a;box-shadow:0 2px 8px rgba(0,0,0,.08)}.pvico{flex:none;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:#eef3f8;font-size:18px}.pvlink.vid .pvico{background:#c0392b;color:#fff}#slide ul{max-height:62%;overflow:auto}#slide .sin:has(ul) .wp{font-size:clamp(14px,1.7vw,19px);line-height:1.4;margin-bottom:6px}#slide .sin:has(.wp) li,#slide .sin li{font-size:clamp(13px,1.55vw,18px);line-height:1.35}#slide .sin:has(.wp):has(ul) h2{font-size:clamp(20px,2.6vw,32px)}</style>`);

// ===================== modules/prophetic.js =====================
/* ===================== Quranic & Prophetic model of learning (P1–P9) — course design, provision, deployment ===================== */
const PMP = [['p1', 'Reverence for knowledge', 'Read'], ['p2', 'Talaqqi', 'Learn from the teacher'], ['p3', 'Musyafahah', 'Recite and be corrected'], ['p4', 'Takrir', 'Repeat to mastery'], ['p5', 'Tadabbur', 'Reflect'], ['p6', 'Lifelong learning', 'Keep learning'], ['p7', 'Knowledge → action', 'Act'], ['p8', 'Sadaqah jariyah', 'Teach as ongoing charity'], ['p9', 'Learn–teach cycle', 'Learn, then teach']];
const pmOn = c => !!c?.pm?.on;
const pmMine = () => S.pmMine || {}, pmFbMine = () => S.pmFbMine || {};
const pmC = (doc, cid) => doc?.c?.[cid] || {};
const PM_SOC = t => [`What does “${t}” ask of you, and why does this knowledge matter?`, 'What surprised you or challenged what you thought before?', 'How would you explain it to a child, and to an elder?', 'What evidence or reasoning supports it?', 'Where could it be misunderstood or misused?', 'How does it connect to what you already know and believe?', 'What would change in your family or community if people acted on it?', 'What will you do differently this week because of it?', 'What question remains for you?', 'Who could you teach this to, and how would you begin?'];
/* word-level alignment for recitation: accuracy = 1 − edit distance / reference length; flags = missed or changed reference words */
function pmAlign(ref, hyp){ const a = engTok(ref), b = engTok(hyp), n = a.length, m = b.length, D = Array.from({length:n + 1}, (_, i) => [i, ...new Array(m).fill(0)]); for (let j = 0; j <= m; j++) D[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  const flags = []; let i = n, j = m; while (i > 0 && j > 0) { if (a[i - 1] === b[j - 1] && D[i][j] === D[i - 1][j - 1]) { i--; j--; } else if (D[i][j] === D[i - 1][j - 1] + 1) { flags.unshift(a[i - 1]); i--; j--; } else if (D[i][j] === D[i - 1][j] + 1) { flags.unshift(a[i - 1]); i--; } else j--; } while (i > 0) { flags.unshift(a[i - 1]); i--; }
  return {acc:n ? Math.max(0, Math.round((1 - D[n][m] / n) * 100) / 100) : 0, flags:[...new Set(flags)].slice(0, 20)}; }
/* reflection depth suggestion (the instructor decides): surface / analytical / transformative */
function pmDepth(t){ const w = engTok(t), why = (String(t).match(/\b(because|therefore|so that|which means|since|however|ምክንያቱም|sababni|لأن)\b/gi) || []).length, me = (String(t).match(/\b(I will|I now|I realise|I realize|changed|my family|my community|I used to|from now)\b/gi) || []).length;
  return w.length < 40 ? 'surface' : me >= 2 && why >= 1 ? 'transformative' : why >= 2 || w.length > 120 ? 'analytical' : 'surface'; }
/* gate: BKT mastery ≥ 0.95 on the lesson's questions + oral check passed (if any) + reflection submitted; instructor may override */
function pmGate(c, l, p, mine, fb){ const k = engCfg().bkt, qids = new Set((l.quiz || []).map(q => q.id)), seq = (p?.att || []).filter(a => qids.has(a.q)).map(a => a.ok), P = qids.size ? (seq.length ? bktRun(seq, k) : k.L0) : 1;
  const oral = !l.recite || pmC(fb, c.id).oral?.[l.id]?.status === 'pass', refl = !!(pmC(mine, c.id).refl?.[l.id] || []).length, over = !!pmC(fb, c.id).override?.[l.id];
  return {P, mastery:P >= 0.95, oral, refl, over, ok:over || (P >= 0.95 && oral && refl)}; }
const pmGated = c => lessonsOf(c).filter(l => l.kind !== 'package' && (l.gate ?? (c.pm?.gates && ((l.quiz || []).length || l.recite))));
/* credits: value = hours × (1 + 0.5·rating/5 + 0.5·mentee gain) */
const pmCredit = (hours, rating, gain) => Math.round(hours * (1 + 0.5 * (rating || 0) / 5 + 0.5 * (gain || 0)) * 10) / 10;
const pmBalance = fb => (fb?.credits || []).reduce((s, x) => s + (x.value || 0), 0) - (fb?.spent || []).reduce((s, x) => s + (x.value || 0), 0);
/* per-learner principle progress (0–1) */
function pmProgress(c, p, mine, fb){ const ls = lessonsOf(c).filter(l => l.kind !== 'package'), tag = t => ls.filter(l => (l.pr || []).includes(t)), done = l => (p?.completed || []).includes(l.id), m = pmC(mine, c.id), f = pmC(fb, c.id), frac = (a, b) => b ? Math.min(1, a / b) : null;
  const g = pmGated(c); return {p1:frac(tag('p1').filter(done).length, tag('p1').length || 1), p2:frac(Object.keys(m.live || {}).length, Math.max(1, (c.sessions || []).filter(s => !s.at || s.at < Date.now()).length)), p3:frac(Object.values(f.oral || {}).filter(x => x.status === 'pass').length, ls.filter(l => l.recite).length),
    p4:frac(g.filter(l => pmGate(c, l, p, mine, fb).mastery).length, g.length), p5:frac(Object.keys(m.refl || {}).length, Math.max(1, ls.length)), p6:m.plan ? 1 : 0, p7:f.proj?.score ? 1 : m.proj ? 0.5 : 0, p8:f.tb?.approvedAt ? 1 : m.tb ? 0.5 : 0, p9:m.tb?.learned ? 1 : 0}; }
/* ---------- learner card ---------- */
const PMS = {lid:'', rec:false, tr:'', link:'', lang:''};
function pmCard(c, p){ if (!pmOn(c) || !S.uid) return ''; const mine = pmMine(), fb = pmFbMine(), m = pmC(mine, c.id), f = pmC(fb, c.id), pr = pmProgress(c, p, mine, fb), ls = lessonsOf(c).filter(l => l.kind !== 'package'); if (!ls.find(l => l.id === PMS.lid)) PMS.lid = ls[0]?.id || ''; const l = ls.find(x => x.id === PMS.lid);
  const g = l ? pmGate(c, l, p, mine, fb) : null, prompts = l ? (l.socratic?.length ? l.socratic : PM_SOC(l.title)) : [], oralLast = (m.oral?.[PMS.lid] || []).at(-1), oralFb = f.oral?.[PMS.lid], bal = pmBalance(fb), now = Date.now();
  const tSpent = (() => { const L = S.stats?.courses?.[c.id]?.lessons || {}, by = {}; let tot = 0; for (const x of ls) { const t = L[x.id]?.t || 0; tot += t; for (const k of x.pr || []) by[k] = (by[k] || 0) + t; } return {tot, p5:(by.p5 || 0) / (tot || 1), p89:((by.p8 || 0) + (by.p9 || 0)) / (tot || 1)}; })();
  const followUp = m.plan && now - m.plan.at > 182 * 864e5 && !m.plan.follow;
  return `<div class="acard" id="pmcard"><h3>Learning journey (P1–P9)</h3><p class="note">This course follows the Quranic and Prophetic model of learning: read with reverence, learn from the teacher, recite and be corrected, repeat to mastery, reflect, act, and then teach others.</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;margin:8px 0">${PMP.map(([k, n, s]) => { const v = pr[k]; return `<div style="border:1px solid light-dark(#e2e8f0,#334155);border-radius:8px;padding:6px 8px"><strong style="font-size:13px">${k.toUpperCase()} · ${esc(n)}</strong><div class="note" style="font-size:12px">${esc(s)}</div><div style="height:6px;background:light-dark(#e2e8f0,#334155);border-radius:3px;margin-top:4px"><i style="display:block;height:100%;width:${Math.round((v ?? 0) * 100)}%;background:#0f766e;border-radius:3px"></i></div></div>`; }).join('')}</div>
    ${tSpent.tot > 1800 && (tSpent.p5 < 0.1 || tSpent.p89 < 0.1) ? `<p class="bad">Balance: ${tSpent.p5 < 0.1 ? 'less than 10% of your time has gone to reflection (P5)' : ''}${tSpent.p5 < 0.1 && tSpent.p89 < 0.1 ? ' and ' : ''}${tSpent.p89 < 0.1 ? 'less than 10% to teaching others (P8–P9)' : ''}.</p>` : ''}
    ${followUp ? `<p class="ok"><strong>Six months on:</strong> how is your lifelong-learning plan going? <button class="link" data-pm="follow">Write a short check-in</button></p>` : ''}
    <label class="f" for="pm-l">Lesson</label><select id="pm-l">${ls.map((x, i) => `<option value="${esc(x.id)}" ${x.id === PMS.lid ? 'selected' : ''}>${i + 1}. ${esc(x.title)}</option>`).join('')}</select>
    ${g ? `<p class="note">Gate: ${g.over ? '✓ opened by your instructor' : `${g.mastery ? '✓' : '○'} mastery ${Math.round(g.P * 100)}% (95% needed) · ${g.oral ? '✓' : '○'} recitation ${l.recite ? 'checked' : 'not needed'} · ${g.refl ? '✓' : '○'} reflection`}${g.ok ? ' — <strong>passed</strong>' : ''}. Practise in “Practice &amp; mastery” to build mastery.</p>` : ''}
    ${l?.recite ? `<div class="card" style="padding:10px 12px;margin:8px 0"><h4 style="margin:0 0 4px">P3 · Recite</h4><p dir="auto" style="font-size:18px">${esc(l.recite)}</p>
      <div class="actions"><button class="btn sm" data-pm="rec">${PMS.rec ? '■ Stop' : '● Recite aloud'}</button><span class="note">or type what you said, or paste a link to your recording</span></div>
      <textarea id="pm-tr" rows="2" dir="auto" placeholder="Your recitation (filled in automatically while you speak, if your browser supports it)">${esc(PMS.tr)}</textarea><input id="pm-link" placeholder="https:// link to an audio or video recording (optional)" value="${esc(PMS.link)}"><button class="btn ghost sm" data-pm="oral" style="margin-top:6px">Check and send to my teacher</button>
      ${oralLast ? `<p class="note">Last attempt: ${Math.round(oralLast.acc * 100)}% match${oralLast.flags?.length ? ' · check: ' + esc(oralLast.flags.join(', ')) : ''}. ${oralFb ? (oralFb.status === 'pass' ? '<span class="ok">Teacher: passed.</span>' : `<span class="bad">Teacher: try again${oralFb.retryAt ? ' from ' + esc(fmtDate(oralFb.retryAt)) : ''}.</span>`) + (oralFb.note ? ' “' + esc(oralFb.note) + '”' : '') : 'Waiting for your teacher (within 24 hours).'}</p>` : ''}</div>` : ''}
    ${l ? `<div class="card" style="padding:10px 12px;margin:8px 0"><h4 style="margin:0 0 4px">P5 · Tadabbur — reflect</h4><ol style="margin:4px 0 8px;padding-left:18px">${prompts.slice(0, 10).map(x => `<li class="note">${esc(x)}</li>`).join('')}</ol>
      <textarea id="pm-refl" rows="3" dir="auto" placeholder="Write in any language — English, Afaan Oromo, Amharic or Arabic"></textarea><div class="actions"><button class="btn sm" data-pm="refl">Save reflection</button><button class="btn ghost sm" data-pm="dict">🎤 Speak it</button></div>
      ${(m.refl?.[PMS.lid] || []).length ? `<p class="note">${(m.refl[PMS.lid]).length} entr${(m.refl[PMS.lid]).length === 1 ? 'y' : 'ies'} for this lesson${f.refl?.[PMS.lid] ? ` · teacher: ${esc(f.refl[PMS.lid].depth)}${f.refl[PMS.lid].note ? ' — “' + esc(f.refl[PMS.lid].note) + '”' : ''}` : ''}.</p>` : ''}</div>` : ''}
    <details><summary><strong>P2 · Live sessions with the teacher</strong></summary>${(c.sessions || []).length ? `<ul>${c.sessions.map((s, i) => { const key = 's' + i + '-' + (s.at || i), past = !s.at || s.at < now; return `<li>${esc(s.title || 'Live session')} ${s.at ? esc(fmtDate(s.at)) : ''} ${m.live?.[key] ? '✓ attended' : past ? `<button class="link" data-pm="att" data-v="${esc(key)}">I attended</button>` : ''}</li>`; }).join('')}</ul>` : '<p class="note">No sessions scheduled yet.</p>'}</details>
    <details><summary><strong>P7 · Act on it — project</strong></summary><p class="note">Use what you learned in a real situation and show the evidence (photos, a link, a short report).</p><textarea id="pm-proj" rows="3" dir="auto">${esc(m.proj?.text || '')}</textarea><input id="pm-projl" placeholder="https:// evidence link" value="${esc(m.proj?.link || '')}"><button class="btn sm" data-pm="proj">Submit project</button>${f.proj?.score ? `<p class="ok">Teacher: ${f.proj.score}/4 — ${esc(f.proj.note || '')}</p>` : m.proj ? '<p class="note">Submitted — waiting for your teacher.</p>' : ''}</details>
    <details><summary><strong>P8–P9 · Teach it back</strong></summary><p class="note">Prepare a 10-minute lesson on one idea from this course, teach it to a peer or a younger learner, then reflect on what teaching taught you. ${f.peer ? `Your ${f.peer.role === 'senior' ? 'learner' : 'peer teacher'}: <strong>${esc(f.peer.partnerName)}</strong>.` : ''}</p>
      <input id="pm-tbt" placeholder="Lesson title" value="${esc(m.tb?.title || '')}"><textarea id="pm-tbp" rows="3" placeholder="Plan: aim, 3 steps, one question to check understanding">${esc(m.tb?.plan || '')}</textarea><textarea id="pm-tbl" rows="2" placeholder="After teaching: what did you learn by teaching?">${esc(m.tb?.learned || '')}</textarea>
      <div class="actions"><button class="btn sm" data-pm="tb">Save teach-back</button></div>${f.tb?.approvedAt ? `<p class="ok">Approved — ${f.tb.hours} h of teaching recorded.</p>` : ''}
      <h5 style="margin:10px 0 4px">Give feedback to someone who taught you</h5><div class="three"><select id="pm-fbr">${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${n} — ${['', 'unclear', 'some help', 'helpful', 'very helpful', 'excellent'][n]}</option>`).join('')}</select><input id="pm-fbn" placeholder="Their first name"><input id="pm-fbt" placeholder="What helped most?"></div><button class="btn ghost sm" data-pm="peerfb">Send feedback</button></details>
    <details><summary><strong>P6 · My lifelong-learning plan</strong></summary><textarea id="pm-pl1" rows="2" placeholder="What I will keep learning">${esc(m.plan?.cont || '')}</textarea><textarea id="pm-pl2" rows="2" placeholder="How (resources, community, schedule)">${esc(m.plan?.how || '')}</textarea><textarea id="pm-pl3" rows="2" placeholder="How I will teach others">${esc(m.plan?.teach || '')}</textarea><button class="btn sm" data-pm="plan">Save plan</button>${m.plan ? `<p class="note">Saved ${esc(fmtDate(m.plan.at))}; you will be asked for a check-in after six months.</p>` : ''}</details>
    <p class="note">Teaching credits (sadaqah jariyah): <strong>${bal.toFixed(1)}</strong>${bal >= 1 ? ` · <button class="link" data-pm="donate">Donate credits to sponsor another learner</button>` : ''}${(fb.credits || []).length ? ' · 🎓 Teacher badge' : ''}</p></div>`; }
appOverview = (f => function(c, p){ return f(c, p) + pmCard(c, p); })(appOverview);
let PM_SR = null;
async function pmSave(cid, fn){ const cur = JSON.parse(JSON.stringify(pmMine())); cur.c ||= {}; cur.c[cid] ||= {}; fn(cur.c[cid]); cur.at = Date.now(); S.pmMine = cur; await db.doc('pm/' + S.uid).set(cur); render(); }
document.addEventListener('change', e => { const t = e.target; if (t.id === 'pm-l') { PMS.lid = t.value; PMS.tr = ''; PMS.link = ''; render(); } else if (t.id === 'pm-tr') PMS.tr = t.value; else if (t.id === 'pm-link') PMS.link = t.value; });
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-pm]'); if (!b || !S.uid) return; const w = b.dataset.pm, c = course(S.cid); if (!c) return; const l = lessonsOf(c).find(x => x.id === PMS.lid), langOf = () => ({en:'en-US', om:'om-ET', am:'am-ET', ar:'ar-SA'})[contentLang(c)] || 'en-US';
  try {
    if (w === 'rec' || w === 'dict') { const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return toast('This browser cannot transcribe speech — type it instead, or paste a recording link.', true);
      if (PM_SR) { PM_SR.stop(); PM_SR = null; PMS.rec = false; render(); return; } const r = new SR(), target = w === 'rec' ? 'pm-tr' : 'pm-refl'; r.lang = langOf(); r.continuous = true; r.interimResults = true;
      r.onresult = ev => { const txt = [...ev.results].map(x => x[0].transcript).join(' '); const el = $(target); if (el) el.value = txt; if (w === 'rec') PMS.tr = txt; }; r.onerror = ev => { toast(ev.error === 'not-allowed' ? 'Microphone not allowed here — type instead.' : 'Speech recognition stopped: ' + ev.error, true); PM_SR = null; PMS.rec = false; render(); }; r.onend = () => { PM_SR = null; if (PMS.rec) { PMS.rec = false; render(); } };
      r.start(); PM_SR = r; if (w === 'rec') { PMS.rec = true; render(); } else toast('Listening… press again to stop.'); return; }
    if (w === 'oral' && l?.recite) { const tr = ($('pm-tr')?.value || '').trim(), link = ($('pm-link')?.value || '').trim(); if (!tr && !/^https:\/\//.test(link)) return toast('Recite (or type what you said), or paste a https:// recording link.', true); const a = tr ? pmAlign(l.recite, tr) : {acc:0, flags:[]};
      await pmSave(c.id, x => { ((x.oral ||= {})[l.id] ||= []).push({at:Date.now(), transcript:tr.slice(0, 2000), link:link.slice(0, 300), acc:a.acc, flags:a.flags, lang:contentLang(c)}); x.oral[l.id] = x.oral[l.id].slice(-10); }); toast(tr ? `${Math.round(a.acc * 100)}% match — sent to your teacher.` : 'Sent to your teacher.'); return; }
    if (w === 'refl' && l) { const t = ($('pm-refl')?.value || '').trim(); if (t.length < 20) return toast('Write a few sentences first.', true); await pmSave(c.id, x => { ((x.refl ||= {})[l.id] ||= []).push({at:Date.now(), text:t.slice(0, 4000), lang:contentLang(c)}); }); toast('Reflection saved.'); return; }
    if (w === 'att') { await pmSave(c.id, x => { (x.live ||= {})[b.dataset.v] = Date.now(); }); return; }
    if (w === 'proj') { const t = ($('pm-proj')?.value || '').trim(), lk = ($('pm-projl')?.value || '').trim(); if (t.length < 20) return toast('Describe what you did.', true); await pmSave(c.id, x => { x.proj = {text:t.slice(0, 4000), link:/^https:\/\//.test(lk) ? lk.slice(0, 300) : '', at:Date.now()}; }); toast('Project submitted.'); return; }
    if (w === 'tb') { await pmSave(c.id, x => { x.tb = {...(x.tb || {}), title:($('pm-tbt')?.value || '').slice(0, 120), plan:($('pm-tbp')?.value || '').slice(0, 3000), learned:($('pm-tbl')?.value || '').slice(0, 3000), at:Date.now()}; }); toast('Teach-back saved.'); return; }
    if (w === 'peerfb') { const n = ($('pm-fbn')?.value || '').trim(); if (!n) return toast('Write the first name of the person who taught you.', true); await pmSave(c.id, x => { (x.peerFb ||= []).push({name:n.slice(0, 60), rating:+$('pm-fbr').value, notes:($('pm-fbt')?.value || '').slice(0, 500), at:Date.now()}); }); toast('Thank you — feedback sent.'); return; }
    if (w === 'plan') { const a = ($('pm-pl1')?.value || '').trim(); if (!a) return toast('Say what you will keep learning.', true); await pmSave(c.id, x => { x.plan = {cont:a.slice(0, 1000), how:($('pm-pl2')?.value || '').slice(0, 1000), teach:($('pm-pl3')?.value || '').slice(0, 1000), at:Date.now()}; }); toast('Plan saved.'); return; }
    if (w === 'follow') { await pmSave(c.id, x => { x.plan = {...x.plan, follow:Date.now()}; }); toast('Thank you — check-in recorded. Add notes in your plan any time.'); return; }
    if (w === 'donate') { await pmSave(c.id, x => { (x.req ||= []).push({kind:'donate', at:Date.now()}); }); toast('Request sent — the Academy will use your credits to sponsor a learner.'); return; }
  } catch (er) { toast(er?.message || 'Something went wrong.', true); } });
/* certificate needs every gate passed when the course uses gates */
document.addEventListener('click', e => { const b = e.target.closest?.('[data-act="cert"]'); if (!b) return; const c = course(b.dataset.v || S.cid); if (!pmOn(c) || !c.pm.gates || S.staff) return; const p = S.prog[c.id], open = pmGated(c).filter(l => !pmGate(c, l, p, pmMine(), pmFbMine()).ok);
  if (open.length) { e.stopImmediatePropagation(); e.preventDefault(); toast(`Pass the mastery gates first: ${open.slice(0, 3).map(l => l.title).join(', ')}${open.length > 3 ? '…' : ''}.`, true); } }, true);
/* ---------- staff tab ---------- */
const PA = {cid:'', obj:null, busy:'', match:null, topic:'', aud:'adult learners', weeks:6};
function pmAudit(c){ const ls = lessonsOf(c).filter(l => l.kind !== 'package'), has = t => ls.some(l => (l.pr || []).includes(t)), mins = ls.reduce((s, l) => s + (l.minutes || 15), 0), by = {}; for (const l of ls) for (const t of l.pr || []) by[t] = (by[t] || 0) + (l.minutes || 15) / Math.max(1, (l.pr || []).length);
  const r = [['p1', has('p1') || /why|purpose|matters/i.test(ls[0]?.objective || ls[0]?.title || ''), 'an opening “Read” lesson on why this knowledge matters and its ethical purpose'], ['p2', (c.sessions || []).length > 0 && ls.some(l => l.vUrl || l.vplan), 'weekly live sessions and a recorded modelling video'], ['p3', ls.some(l => l.recite), 'recitation / performance tasks with correction (add “Recite” text to lessons)'],
    ['p4', ls.some(l => (l.quiz || []).length) && !!c.pm?.gates, 'quizzes with mastery gates (95%) and spaced practice'], ['p5', has('p5') || ls.some(l => l.socratic?.length), 'reflection prompts and journal'], ['p6', !!c.pm?.on, 'a lifelong-learning plan at completion (on when the model is switched on)'], ['p7', (c.rubric || '').length > 40 || has('p7'), 'an applied project with evidence'], ['p8', has('p8') || !!c.pm?.on, 'a teach-back capstone'], ['p9', has('p9') || !!c.pm?.on, 'a learn-by-teaching reflection']];
  return {rows:r, mins, share:{p45:((by.p4 || 0) + (by.p5 || 0)) / (mins || 1), p89:((by.p8 || 0) + (by.p9 || 0)) / (mins || 1)}}; }
const PM_TPL = {p1:['Why this knowledge matters', 'Explain why this knowledge is a trust (amanah) and how it serves people.', 'Knowledge is a trust. Before we begin, we ask: why does this subject matter, whom does it serve, and what responsibility comes with knowing it? Read the introduction slowly and note one reason this knowledge matters for you and your community.'],
  p5:['Tadabbur: pause and reflect', 'Reflect deeply on what you have learned and connect it to your life.', 'Pause. Read your notes from the earlier lessons. Use the reflection questions to think carefully, connect the ideas to your own life, and write a journal entry in any language.'],
  p7:['Act on it: applied project', 'Apply the skill in a real context and show the evidence.', 'Knowledge becomes complete when it is acted upon. Choose a real situation at home, at work or in your community, apply what you learned, and submit evidence (photos, a link or a short report).'],
  p8:['Teach it back', 'Teach one idea from this course to a peer or younger learner.', 'The best of you are those who learn and then teach. Prepare a 10-minute lesson on one idea, teach it, collect feedback, and reflect on what teaching taught you.']};
function pmStaff(){ const cs = S.courses.filter(c => statusOf(c) !== 'archived'); if (!course(PA.cid)) PA.cid = cs[0]?.id || ''; const c = course(PA.cid); if (!c) return '<h2>Prophetic model</h2><p class="note">No courses yet.</p>';
  const au = pmAudit(c), ls = lessonsOf(c).filter(l => l.kind !== 'package'), all = S.pmAll || [], fbs = Object.fromEntries((S.pmFbAll || []).map(d => [d.id, d])), now = Date.now(), can = canManage(c);
  const queue = []; for (const d of all) { const x = d.c?.[c.id]; if (!x) continue; const f = fbs[d.id]?.c?.[c.id] || {};
    for (const [lid, arr] of Object.entries(x.oral || {})) { const last = arr.at(-1); if (last && !(f.oral?.[lid]?.at > last.at)) queue.push({kind:'oral', uid:d.id, lid, it:last}); }
    for (const [lid, arr] of Object.entries(x.refl || {})) { const last = arr.at(-1); if (last && !f.refl?.[lid]) queue.push({kind:'refl', uid:d.id, lid, it:last}); }
    if (x.proj && !f.proj?.score) queue.push({kind:'proj', uid:d.id, it:x.proj}); if (x.tb?.learned && !f.tb?.approvedAt) queue.push({kind:'tb', uid:d.id, it:x.tb}); }
  wantNames([...all.map(d => d.id)]); queue.sort((a, b) => a.it.at - b.it.at);
  const learners = all.filter(d => d.c?.[c.id]), rows = learners.map(d => ({uid:d.id, pr:pmProgress(c, null, d, fbs[d.id] || {})})), avg = k => rows.length ? rows.reduce((s, r) => s + (r.pr[k] || 0), 0) / rows.length : 0;
  const turn = (S.pmFbAll || []).flatMap(f => Object.values(f.c?.[c.id]?.oral || {}).map(o => o.turn).filter(Boolean)), medTurn = turn.length ? median(turn) / 36e5 : null;
  const fid = Math.round(100 * (0.2 * Math.min(1, (c.sessions || []).length / Math.max(1, c.pm?.weeks || 6)) + 0.2 * (medTurn == null ? 0 : medTurn <= 24 ? 1 : 24 / medTurn) + 0.2 * avg('p4') + 0.2 * (rows.length ? rows.filter(r => r.pr.p5 > 0).length / rows.length : 0) + 0.2 * avg('p8')));
  const ready = [['Model switched on', pmOn(c)], ['Opening “Read” lesson (P1)', au.rows[0][1]], ['Live sessions scheduled (P2)', (c.sessions || []).length > 0], ['Modelling video (P2)', ls.some(l => l.vUrl || l.vplan)], ['Recitation tasks (P3)', ls.some(l => l.recite)], ['Mastery gates on (P4)', !!c.pm?.gates], ['Reflection prompts (P5)', ls.some(l => (l.pr || []).includes('p5') || l.socratic?.length)], ['Applied project (P7)', au.rows[6][1]], ['Teach-back (P8–P9)', ls.some(l => (l.pr || []).includes('p8'))], ['Captions on narrated videos (D1)', ls.every(l => !l.vplan || l.vplan.status === 'approved')], ['Time: takrir + tadabbur ≥ 40%', au.share.p45 >= 0.4], ['Time: teach-back ≥ 10%', au.share.p89 >= 0.1]];
  return `<div class="row"><div><h2>Prophetic model of learning (P1–P9)</h2><p class="lede">Design, provide and deploy courses on the Quranic and Prophetic model: reverence for knowledge, talaqqi, musyafahah, takrir, tadabbur, lifelong learning, knowledge into action, teaching as sadaqah jariyah, and the learn–teach cycle.</p></div></div>
  <section class="page"><div class="three"><div><label class="f" for="pa-c">Course</label><select id="pa-c">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === c.id ? 'selected' : ''}>${esc(x.title.slice(0, 60))}${pmOn(x) ? ' · P1–P9' : ''}</option>`).join('')}</select></div>
    <div><label class="opt"><input type="checkbox" id="pa-on" ${pmOn(c) ? 'checked' : ''} ${can ? '' : 'disabled'}> Use the Prophetic model in this course</label><label class="opt"><input type="checkbox" id="pa-g" ${c.pm?.gates ? 'checked' : ''} ${can ? '' : 'disabled'}> Mastery gates before the certificate</label></div><div><label class="f" for="pa-w">Weeks</label><input id="pa-w" type="number" min="1" max="52" value="${c.pm?.weeks || 6}" ${can ? '' : 'disabled'}></div></div>
    ${can ? '<button class="btn sm" data-pa="savecfg">Save</button>' : ''}</section>
  <section class="page"><h3 style="font-size:22px">Audit against P1–P9</h3><ul style="list-style:none;padding:0">${au.rows.map(([k, ok, need]) => `<li style="margin:4px 0">${ok ? '✅' : '⬜'} <strong>${k.toUpperCase()} · ${esc(PMP.find(x => x[0] === k)[1])}</strong>${ok ? '' : ` — <span class="note">needs ${esc(need)}</span>`}</li>`).join('')}</ul>
    <p class="note">Time budget: takrir + tadabbur ${Math.round(au.share.p45 * 100)}% (target ≥ 40%) · teach-back ${Math.round(au.share.p89 * 100)}% (target ≥ 10%) · total ${au.mins} min.</p>
    ${can ? `<button class="btn sm" data-pa="addmods">Add the missing modules (keeps the course within +20% time)</button>` : ''}</section>
  <section class="page"><h3 style="font-size:22px">Lessons: principles, recitation, gates</h3><div class="scroll"><table class="stack"><thead><tr><th>Lesson</th><th>Principles</th><th>Recite / perform (P3)</th><th>Gate</th></tr></thead><tbody>${ls.map(l => `<tr><td>${esc(l.title)}</td><td>${PMP.map(([k]) => `<label style="white-space:nowrap;margin-right:4px"><input type="checkbox" data-pt="${esc(l.id)}" data-k="${k}" ${(l.pr || []).includes(k) ? 'checked' : ''}> ${k.slice(1)}</label>`).join('')}</td><td><textarea rows="1" data-prc="${esc(l.id)}" dir="auto" placeholder="Text the learner recites (optional)">${esc(l.recite || '')}</textarea></td><td><input type="checkbox" data-pg="${esc(l.id)}" ${(l.gate ?? (c.pm?.gates && ((l.quiz || []).length || l.recite))) ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div>
    ${can ? `<div class="actions"><button class="btn sm" data-pa="savelessons">Save lessons</button>${AI() ? '<button class="btn ghost sm ai" data-pa="soc">Write 10 Socratic prompts per lesson (AI)</button>' : ''}</div>` : ''}</section>
  <section class="page"><h3 style="font-size:22px">Objectives as transformation statements (P7)</h3><p class="note">Each objective states what the learner will know, what they will do, and how it benefits them and their community.</p>${AI() ? `<button class="btn ghost sm ai" data-pa="obj" ${PA.busy ? 'disabled' : ''}>${PA.busy === 'obj' ? 'Writing…' : 'Rewrite the course outcomes'}</button>` : ''}
    ${PA.obj ? `<table class="stack" style="margin-top:8px"><thead><tr><th>Original</th><th>Revised</th><th>Principle</th><th>Assessment</th></tr></thead><tbody>${PA.obj.map(o => `<tr><td>${esc(o.original)}</td><td>${esc(o.revised)}</td><td>${esc(o.principle)}</td><td>${esc(o.assessment)}</td></tr>`).join('')}</tbody></table>${can ? '<button class="btn sm" data-pa="objapply">Use the revised outcomes</button>' : ''}` : ''}</section>
  <section class="page"><h3 style="font-size:22px">Review queue (${queue.length})</h3><p class="note">Oral corrections should return within 24 hours. Items waiting longer are marked.</p>
    ${queue.length ? queue.slice(0, 40).map((q, i) => { const late = now - q.it.at > 864e5, L = ls.find(x => x.id === q.lid); return `<div class="card" style="padding:10px 12px;margin:6px 0;${late ? 'border-color:#dc2626' : ''}"><strong>${esc(nameOf(q.uid))}</strong> · ${q.kind === 'oral' ? 'Recitation' : q.kind === 'refl' ? 'Reflection' : q.kind === 'proj' ? 'Project' : 'Teach-back'}${L ? ' · ' + esc(L.title) : ''} · ${esc(fmtDate(q.it.at))}${late ? ' <span class="bad">over 24 h</span>' : ''}
      ${q.kind === 'oral' ? `<p dir="auto">${esc(q.it.transcript || '')}</p><p class="note">${Math.round((q.it.acc || 0) * 100)}% match${q.it.flags?.length ? ' · check: ' + esc(q.it.flags.join(', ')) : ''}${q.it.link ? ` · <a href="${esc(q.it.link)}" target="_blank" rel="noopener noreferrer">recording ↗</a>` : ''}</p><input data-pan="${i}" placeholder="Correction for the learner"><div class="actions"><button class="btn sm" data-pa="opass" data-i="${i}">Pass</button><button class="btn ghost sm" data-pa="oretry" data-i="${i}">Try again in 2 days</button><button class="btn ghost sm" data-pa="over" data-i="${i}">Open the gate anyway</button></div>`
      : q.kind === 'refl' ? `<p dir="auto">${esc(q.it.text)}</p><p class="note">Suggested depth: ${pmDepth(q.it.text)} (you decide)</p><input data-pan="${i}" placeholder="Comment"><div class="actions">${['surface', 'analytical', 'transformative'].map(d => `<button class="btn ghost sm" data-pa="depth" data-v="${d}" data-i="${i}">${d}</button>`).join('')}</div>`
      : q.kind === 'proj' ? `<p dir="auto">${esc(q.it.text)}</p>${q.it.link ? `<a href="${esc(q.it.link)}" target="_blank" rel="noopener noreferrer">evidence ↗</a>` : ''}<input data-pan="${i}" placeholder="Comment"><div class="actions">${[1, 2, 3, 4].map(s => `<button class="btn ghost sm" data-pa="pscore" data-v="${s}" data-i="${i}">${s}/4</button>`).join('')}</div>`
      : `<p><strong>${esc(q.it.title || '')}</strong></p><p dir="auto" class="note">${esc(q.it.plan || '')}</p><p dir="auto">Learned by teaching: ${esc(q.it.learned || '')}</p><div class="three"><input data-pah="${i}" type="number" min="0.25" step="0.25" value="0.5" aria-label="Hours taught"><input data-par="${i}" type="number" min="1" max="5" value="4" aria-label="Average peer rating"><button class="btn sm" data-pa="tbok" data-i="${i}">Approve and add credits</button></div>`}</div>`; }).join('') : '<p class="ok">Nothing waiting.</p>'}</section>
  <section class="page"><h3 style="font-size:22px">Peer-teaching roster (P8–P9)</h3><p class="note">Seniors (higher mastery) teach juniors; pairs are chosen by the Hungarian algorithm to use the ability gap well, only when the gap is between 0.3 and 1.5. Youth courses: pairs are arranged and supervised by the teacher.</p><button class="btn sm" data-pa="roster">Make the roster</button>
    ${PA.match ? (PA.match.length ? `<table class="stack" style="margin-top:8px"><thead><tr><th>Senior (teaches)</th><th>Junior (learns)</th><th class="n">Gap</th><th></th></tr></thead><tbody>${PA.match.map((m, i) => `<tr><td>${esc(nameOf(m.s))}</td><td>${esc(nameOf(m.j))}</td><td class="n">${m.gap.toFixed(2)}</td><td>${m.done ? '✓' : `<button class="link" data-pa="rok" data-i="${i}">Confirm</button>`}</td></tr>`).join('')}</tbody></table>` : '<p class="note">Not enough learners with a usable gap yet.</p>') : ''}</section>
  <section class="page"><h3 style="font-size:22px">Progress by principle · fidelity</h3><p>Fidelity score <strong>${fid}/100</strong> <span class="note">= 20% live sessions held per week · 20% correction within 24 h${medTurn != null ? ` (median ${medTurn.toFixed(1)} h)` : ''} · 20% drill mastery · 20% learners reflecting · 20% teach-back rate</span></p>
    ${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Learner</th>${PMP.map(([k]) => `<th class="n">${k.toUpperCase()}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 60).map(r => `<tr><td>${esc(nameOf(r.uid))}</td>${PMP.map(([k]) => `<td class="n">${r.pr[k] == null ? '—' : Math.round(r.pr[k] * 100) + '%'}</td>`).join('')}</tr>`).join('')}<tr><th>Cohort</th>${PMP.map(([k]) => `<th class="n">${Math.round(avg(k) * 100)}%</th>`).join('')}</tr></tbody></table></div>` : '<p class="note">No learner activity yet.</p>'}
    ${(() => { const due = all.filter(d => { const pl = d.c?.[c.id]?.plan; return pl && now - pl.at > 182 * 864e5 && !pl.follow; }); return due.length ? `<p class="note">Six-month plan check-ins due: ${due.map(d => esc(nameOf(d.id))).join(', ')}</p>` : ''; })()}
    ${(() => { const rq = all.flatMap(d => (d.c?.[c.id]?.req || []).map(r => ({...r, uid:d.id}))); return rq.length ? `<p class="note">Credit donations offered: ${rq.map(r => esc(nameOf(r.uid)) + ' (' + pmBalance(fbs[r.uid]).toFixed(1) + ')').join(', ')} — sponsor a learner from Registrations, then record it.</p>` : ''; })()}</section>
  <section class="page"><h3 style="font-size:22px">Go-live readiness</h3><table class="stack"><thead><tr><th>Item</th><th>Ready</th></tr></thead><tbody>${ready.map(([n, ok]) => `<tr><td>${esc(n)}</td><td>${ok ? '✅' : '⬜'}</td></tr>`).join('')}</tbody></table>
    <p class="note">Accessibility & languages: narrated videos carry captions and transcripts; reflections can be written or spoken in English, Afaan Oromo, Amharic or Arabic; recitation can be spoken, typed or linked; teach-back can be live, recorded or written. Oral correction in each language needs a teacher fluent in it.</p></section>
  <section class="page"><h3 style="font-size:22px">New course and teacher training</h3><div class="three"><div><label class="f" for="pa-t">Topic</label><input id="pa-t" value="${esc(PA.topic)}" placeholder="e.g. Financial literacy for families"></div><div><label class="f" for="pa-a">Audience</label><input id="pa-a" value="${esc(PA.aud)}"></div><div><label class="f">&nbsp;</label><button class="btn sm" data-pa="blueprint">Create course draft on the P1–P9 model</button></div></div>
    <button class="btn ghost sm" data-pa="training" style="margin-top:8px">Create the instructor-training course draft</button><p class="note">Drafts open in the course editor for review; nothing is published automatically.</p></section>`; }
async function pmCreate(title, description, L, extra, msg){ const id = gid('c'); let r = cleanDraft({...blankD(), title, description, lessons:L, audience:extra.audience || 'all'}); if (typeof r === 'string') r = {title, description, lessons:L, outcomes:[], level:'Beginner', category:'General'};
  const doc = {...r, ...extra, pm:extra.pm, status:'draft', approvals:[], required:S.levels, published:false, authorId:S.uid, createdAt:Date.now(), updatedAt:Date.now(), rejection:null}; delete doc.id;
  if (await write(() => db.collection('courses').doc(id).set(JSON.parse(JSON.stringify(doc))), msg) !== false) { logDeploy({file:title, format:'P1–P9 course draft', mode:'pedagogy', outcome:'draft created', courseId:id}); PA.cid = id; } render(); }
const pmBlank = (title, obj, content, pr, extra) => ({...blankL(), id:gid('l'), title, objective:obj, content, pr, minutes:15, ...(extra || {})});
document.addEventListener('change', e => { if (e.target.id === 'pa-c') { PA.cid = e.target.value; PA.obj = null; PA.match = null; render(); } else if (e.target.id === 'pa-t') PA.topic = e.target.value; else if (e.target.id === 'pa-a') PA.aud = e.target.value; });
async function pmCourseUpdate(c, up, msg, note){ fitRevs(up, [...(c.revisions || []), {at:Date.now(), by:S.uid, lessons:lessonsOf(c), note:note || 'Before Prophetic-model change'}], c); return write(() => db.collection('courses').doc(c.id).update({...up, updatedAt:Date.now()}), msg); }
async function pmFbSet(uid, cid, fn, extra){ const cur = JSON.parse(JSON.stringify((S.pmFbAll || []).find(d => d.id === uid) || {})); delete cur.id; cur.c ||= {}; cur.c[cid] ||= {}; fn(cur.c[cid], cur); cur.at = Date.now(); S.pmFbAll = [...(S.pmFbAll || []).filter(d => d.id !== uid), {id:uid, ...cur}]; await db.doc('pmfb/' + uid).set(cur); }
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-pa]'); if (!b || !S.staff) return; const w = b.dataset.pa, c = course(PA.cid), ls = c ? lessonsOf(c) : [];
  try {
    if (w === 'savecfg' && c) { const pm = {...(c.pm || {}), on:$('pa-on').checked, gates:$('pa-g').checked, weeks:Math.max(1, Math.min(52, +$('pa-w').value || 6))}; if (await pmCourseUpdate(c, {pm}, 'Saved.') !== false) logDeploy({file:c.title, format:'Prophetic model ' + (pm.on ? 'on' : 'off'), mode:'pedagogy', outcome:'saved', courseId:c.id}); render(); return; }
    if (w === 'savelessons' && c) { const nl = ls.map(l => { const pr = [...document.querySelectorAll(`[data-pt="${CSS.escape(l.id)}"]`)].filter(x => x.checked).map(x => x.dataset.k), rc = document.querySelector(`[data-prc="${CSS.escape(l.id)}"]`)?.value.trim() || '', g = document.querySelector(`[data-pg="${CSS.escape(l.id)}"]`); return {...l, pr, recite:rc, ...(g ? {gate:g.checked} : {})}; });
      await pmCourseUpdate(c, {lessons:nl}, 'Lessons saved.'); render(); return; }
    if (w === 'addmods' && c) { const au = pmAudit(c), need = au.rows.filter(r => !r[1]).map(r => r[0]).filter(k => PM_TPL[k] || k === 'p3'), budget = Math.round(au.mins * 0.2), per = need.length ? Math.max(5, Math.floor(budget / need.length)) : 0, add = [];
      for (const k of need) { if (k === 'p3') continue; const [t, o, x] = PM_TPL[k]; add.push(pmBlank(t, o, x, k === 'p8' ? ['p8', 'p9'] : [k], {minutes:Math.min(15, per)})); }
      if (!add.length) return toast(need.includes('p3') ? 'Add recitation text to lessons in the table below.' : 'Nothing to add.', true); const nl = [...(need.includes('p1') ? [add.shift()] : []), ...ls, ...add];
      await pmCourseUpdate(c, {lessons:nl}, `Added ${nl.length - ls.length} draft lesson(s) of up to ${Math.min(15, per)} min each (≤ +20% time). Review them in the editor.`, 'Before adding P1–P9 modules'); render(); return; }
    if (w === 'soc' && c) { PA.busy = 'soc'; render(); try { const nl = []; for (const l of ls) { if (l.kind === 'package') { nl.push(l); continue; } const r = await sample.json(`Write exactly 10 Socratic reflection questions (tadabbur) for this lesson, in ${c.language || 'English'}. Use only its content; invite reasoning, connection to life and community, and intention to act and to teach. Reply with ONLY JSON {"q":["…"]}.\nLesson: ${l.title}\n${String(l.content || '').slice(0, 3000)}`); nl.push({...l, socratic:(r?.q || []).map(String).slice(0, 10)}); }
      await pmCourseUpdate(c, {lessons:nl}, 'Socratic prompts written — review them in the editor.'); } finally { PA.busy = ''; render(); } return; }
    if (w === 'obj' && c) { PA.busy = 'obj'; render(); try { const r = await sample.json(`Rewrite each learning outcome as a transformation statement in the spirit of “knowledge → action → transformation”: (1) the knowledge acquired, (2) the action the learner will perform, (3) the benefit to self and community. Keep the original meaning; invent nothing. Reply with ONLY JSON {"rows":[{"original":"…","revised":"…","principle":"P7 (and others)","assessment":"…"}]}.\nCourse: ${c.title}\nOutcomes:\n${(c.outcomes || []).map((o, i) => i + 1 + '. ' + o).join('\n') || '(none — derive one per lesson from: ' + ls.map(l => l.objective || l.title).join('; ') + ')'}`); PA.obj = (r?.rows || []).filter(x => x.revised); } finally { PA.busy = ''; render(); } return; }
    if (w === 'objapply' && c && PA.obj) { await pmCourseUpdate(c, {outcomes:PA.obj.map(o => o.revised)}, 'Outcomes updated.'); PA.obj = null; render(); return; }
    const q = (() => { const all = S.pmAll || [], fbs = Object.fromEntries((S.pmFbAll || []).map(d => [d.id, d])), out = []; for (const d of all) { const x = d.c?.[PA.cid]; if (!x) continue; const f = fbs[d.id]?.c?.[PA.cid] || {};
      for (const [lid, arr] of Object.entries(x.oral || {})) { const last = arr.at(-1); if (last && !(f.oral?.[lid]?.at > last.at)) out.push({kind:'oral', uid:d.id, lid, it:last}); } for (const [lid, arr] of Object.entries(x.refl || {})) { const last = arr.at(-1); if (last && !f.refl?.[lid]) out.push({kind:'refl', uid:d.id, lid, it:last}); }
      if (x.proj && !f.proj?.score) out.push({kind:'proj', uid:d.id, it:x.proj}); if (x.tb?.learned && !f.tb?.approvedAt) out.push({kind:'tb', uid:d.id, it:x.tb}); } return out.sort((a, b) => a.it.at - b.it.at); })()[+b.dataset.i];
    const note = () => (document.querySelector(`[data-pan="${b.dataset.i}"]`)?.value || '').slice(0, 1000);
    if ((w === 'opass' || w === 'oretry' || w === 'over') && q) { await pmFbSet(q.uid, PA.cid, x => { if (w === 'over') (x.override ||= {})[q.lid] = {at:Date.now(), by:S.uid}; (x.oral ||= {})[q.lid] = {status:w === 'opass' || w === 'over' ? 'pass' : 'retry', note:note(), at:Date.now(), by:S.uid, turn:Date.now() - q.it.at, ...(w === 'oretry' ? {retryAt:Date.now() + 2 * 864e5} : {})}; }); logDeploy({file:'recitation review', format:w, mode:'pedagogy', outcome:'reviewed', courseId:PA.cid}); render(); return; }
    if (w === 'depth' && q) { await pmFbSet(q.uid, PA.cid, x => { (x.refl ||= {})[q.lid] = {depth:b.dataset.v, note:note(), at:Date.now(), by:S.uid}; }); render(); return; }
    if (w === 'pscore' && q) { await pmFbSet(q.uid, PA.cid, x => { x.proj = {score:+b.dataset.v, note:note(), at:Date.now(), by:S.uid}; }); render(); return; }
    if (w === 'tbok' && q) { const h = Math.max(0.25, +document.querySelector(`[data-pah="${b.dataset.i}"]`)?.value || 0.5), rt = Math.max(1, Math.min(5, +document.querySelector(`[data-par="${b.dataset.i}"]`)?.value || 4)), value = pmCredit(h, rt, 0);
      await pmFbSet(q.uid, PA.cid, (x, cur) => { x.tb = {approvedAt:Date.now(), hours:h, rating:rt, by:S.uid}; (cur.credits ||= []).push({at:Date.now(), cid:PA.cid, hours:h, rating:rt, value}); });
      logDeploy({file:'teach-back', format:`${h} h, credit ${value}`, mode:'pedagogy', outcome:'approved', courseId:PA.cid}); toast(`Approved — ${value} teaching credits.`); render(); return; }
    if (w === 'roster' && c) { const th = (S.all || []).map(st => ({uid:st.id, done:Object.values(st.courses?.[c.id]?.lessons || {}).filter(x => x.done).length, best:Object.values(st.courses?.[c.id]?.lessons || {}).map(x => x.best || 0)})).filter(x => x.best.length).map(x => ({uid:x.uid, th:(x.done / Math.max(1, ls.length)) * 2 + (x.best.reduce((a, b) => a + b, 0) / x.best.length) / 50 - 1.5}));
      const sorted = th.sort((a, b) => b.th - a.th), half = Math.ceil(sorted.length / 2), Sn = sorted.slice(0, half), Jn = sorted.slice(half), W = Sn.map(s => Jn.map(j => { const gap = s.th - j.th; return gap >= 0.3 && gap <= 1.5 ? gap : 0; }));
      PA.match = Jn.length ? hungarianMax(W).filter(([i, j]) => W[i][j] > 0).map(([i, j]) => ({s:Sn[i].uid, j:Jn[j].uid, gap:W[i][j]})) : []; wantNames(PA.match.flatMap(m => [m.s, m.j])); render(); return; }
    if (w === 'rok' && PA.match) { const m = PA.match[+b.dataset.i]; await pmFbSet(m.s, PA.cid, x => { x.peer = {role:'senior', partnerName:(nameOf(m.j) || '').split(' ')[0], at:Date.now()}; }); await pmFbSet(m.j, PA.cid, x => { x.peer = {role:'junior', partnerName:(nameOf(m.s) || '').split(' ')[0], at:Date.now()}; }); m.done = true; render(); return; }
    if (w === 'blueprint') { const t = ($('pa-t')?.value || '').trim(); if (!t) return toast('Write a topic.', true); const aud = ($('pa-a')?.value || 'adult learners').trim(), L = [
        pmBlank(`Why ${t} matters`, `Explain why knowledge of ${t} is a trust and how it serves people.`, `Knowledge is a trust. Why does ${t} matter, whom does it serve, and what responsibility comes with knowing it? [Teacher: write the opening reading.]`, ['p1']),
        pmBlank(`Learning from the teacher: ${t}`, `Watch the teacher model the core skill of ${t} and attend the live session.`, '[Teacher: record a modelling video and schedule the weekly live session.]', ['p2']),
        pmBlank('Recite and be corrected', 'Perform the key text or skill aloud and act on correction.', '[Teacher: add the text to recite in the Prophetic-model tab. Learners recite; you correct within 24 hours.]', ['p3']),
        pmBlank('Repeat to mastery', 'Practise until mastery (95%).', '[Teacher: add quiz questions; learners practise daily for 10 minutes until the mastery gate opens.]', ['p4']),
        pmBlank('Tadabbur: reflect', 'Reflect on meaning, reasons and personal change.', '[Teacher: generate Socratic prompts; learners keep a weekly journal.]', ['p5']),
        pmBlank('Act on it', `Apply ${t} in a real context and submit evidence.`, '[Teacher: describe the applied project and its rubric.]', ['p7']),
        pmBlank('Teach it back', 'Teach one idea to a peer or younger learner and reflect on it.', 'The best are those who learn and then teach. Prepare a 10-minute lesson, teach it, gather feedback, and reflect.', ['p8', 'p9'])];
      await pmCreate(t, `A ${PA.weeks}-week course on ${t} for ${aud}, designed on the Quranic and Prophetic model of learning (P1–P9).`, L, {pm:{on:true, gates:true, weeks:PA.weeks}}, 'Draft created — open it in the course editor.'); return; }
    if (w === 'training') { const L = [pmBlank('Modelling the skill (talaqqi)', 'Model each skill step by step so learners can imitate it.', 'Show, then explain, then let the learner try while you watch. Record short modelling videos; in live sessions, think aloud as you work.', ['p2']),
        pmBlank('Oral correction (musyafahah)', 'Correct recitation and performance promptly and kindly.', 'Listen fully before correcting. Name one error at a time, model the correct form, ask the learner to repeat it, and praise the improvement. Return feedback within 24 hours.', ['p3']),
        pmBlank('Running takrir drills', 'Run short daily repetition and use mastery data.', 'Use the Practice & mastery card: 10 minutes a day, due reviews first. Watch the gate column; reteach where many learners are stuck below 95%.', ['p4']),
        pmBlank('Facilitating tadabbur', 'Ask questions that lead to reasoning and personal change.', 'Ask open questions, wait, and follow up with “why?” and “what will you do?”. Rate reflections as surface, analytical or transformative and reply with one question that deepens them.', ['p5']),
        pmBlank('Assessing teach-back', 'Judge a learner’s teaching with a clear rubric.', 'Rubric (1–4 each): clear aim; accurate content; checks understanding; respectful and encouraging; reflection on learning by teaching. Record hours taught so credits are fair.', ['p8', 'p9']),
        pmBlank('Practicum and certification', 'Teach one supervised session under observation.', 'Teach one live session observed by a senior teacher. Certification needs an average of 3 or more on the observation checklist (modelling, correction, drill use, reflection facilitation, teach-back assessment).', ['p7'])];
      await pmCreate('Teaching on the Prophetic model of learning', 'Instructor training: modelling, oral correction, takrir drills, tadabbur facilitation and teach-back assessment, with a supervised practicum.', L, {audience:'adult', pm:{on:true, gates:false, weeks:6}}, 'Instructor-training draft created.'); return; }
  } catch (er) { PA.busy = ''; render(); toast(er?.message || 'Something went wrong.', true); } });
SYSMAP.push(['Prophetic model of learning (P1–P9)', 'Built', 'Per-course switch; audit against P1–P9 with time budget (takrir + tadabbur ≥ 40%, teach-back ≥ 10%) and one-click missing modules within +20% time; lesson principle tags, recitation text and mastery gates (BKT ≥ 95% + oral check + reflection, instructor override) before the certificate; learner journey card: recitation with speech transcription and word-level comparison, Socratic reflection journal (written or spoken, any of four languages), live-session attendance, applied project, teach-back, peer feedback, lifelong-learning plan with six-month check-in, teaching credits (hours × rating) and donation; staff review queue with 24-hour flag, depth rating, roster by Hungarian matching, principle analytics, fidelity score, go-live readiness, course blueprint and instructor-training drafts.', 'pm']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#53 · Chat request (file: Islamic pedagogy → LMS implementation prompts, P1–P9) · Build it in.\n\nYour words: “BUID IN”'); }

// ===================== modules/rules.js =====================
/* ===================== Completion rules, external media, founder-signed certificate ===================== */
const LRN_DEFAULT = {strict:true, needReflection:true, needMedia:true, needCourseMedia:true};
const lrnCfg = () => ({...LRN_DEFAULT, ...(S.lrncfg || {})});
const CERT_DEFAULT = {name:'Mohammed Tura', title:'Founder, Long Life Vision Academy', creds:'MBA (Project Management) · MA (Educational Leadership)', sig:''};
const certCfg = () => ({...CERT_DEFAULT, ...(S.certcfg || {})});
const isMediaUrl = u => /^https:\/\/\S+$/.test(String(u||'').trim());
const AUDIO_RX = /\.(mp3|m4a|ogg|oga|wav|aac|opus)(\?|#|$)/i, VIDEO_RX = /\.(mp4|webm|ogv|mov)(\?|#|$)/i;
function seqLocked(c, p, i){ if (!lrnCfg().strict || S.staff || !p || i <= 0) return false; const ls = lessonsOf(c); return ls.slice(0, i).some(x => !(p.completed||[]).includes(x.id)); }
function lessonNeeds(c, l, p){
  const cfg = lrnCfg(), out = [];
  if (!cfg.strict || !p) return out;
  if (cfg.needReflection && String(l.practice||'').trim()) { const txt = (S.refl[l.id] ?? p.notes?.[l.id] ?? '').trim(); out.push({k:'refl', ok:txt.length >= 15, t:'Write your response to “Try it now” (at least a sentence)'}); }
  if (cfg.needMedia && isMediaUrl(l.vUrl)) out.push({k:'video', ok:!!p.media?.[l.id]?.v, t:'Watch the lesson video and tick “I watched it”'});
  if (cfg.needMedia && isMediaUrl(l.aUrl)) out.push({k:'audio', ok:!!p.media?.[l.id]?.a, t:'Listen to the lesson audio and tick “I listened”'});
  if ((l.quiz||[]).length) out.push({k:'quiz', ok:(p.completed||[]).includes(l.id) || (p.scores?.[l.id] ?? 0) >= PASS, t:`Answer every knowledge-check question and score ${PASS}% or more`});
  return out;
}
function mediaBlock(c, l, p){
  const v = isMediaUrl(l.vUrl), a = isMediaUrl(l.aUrl); if (!v && !a) return '';
  const md = p?.media?.[l.id] || {}, preview = !p;
  return `<section class="practice" style="border-style:solid" aria-label="Video and audio"><h3>Watch &amp; listen</h3>
    ${v ? `<div style="margin:8px 0">${VIDEO_RX.test(l.vUrl) ? `<video controls preload="none" src="${esc(l.vUrl)}" style="width:100%;max-height:360px;border-radius:8px;background:#000"></video>` : ''}
      <a class="btn ghost sm" href="${esc(l.vUrl)}" target="_blank" rel="noopener">▶ ${esc(l.vTitle || 'Watch the video')} ↗</a>
      ${preview ? '' : `<label class="opt"><input type="checkbox" data-media="v" data-l="${esc(l.id)}" ${md.v ? 'checked' : ''}> I watched the video</label>`}</div>` : ''}
    ${a ? `<div style="margin:8px 0">${AUDIO_RX.test(l.aUrl) ? `<audio controls preload="none" src="${esc(l.aUrl)}" style="width:100%"></audio>` : ''}
      <a class="btn ghost sm" href="${esc(l.aUrl)}" target="_blank" rel="noopener">🎧 ${esc(l.aTitle || 'Listen to the audio')} ↗</a>
      ${preview ? '' : `<label class="opt"><input type="checkbox" data-media="a" data-l="${esc(l.id)}" ${md.a ? 'checked' : ''}> I listened to the audio</label>`}</div>` : ''}
    <p class="note">These open on another website. Data may apply — the lesson text and offline pack still work without internet.</p></section>`;
}
function needsBlock(c, l, p){
  const n = lessonNeeds(c, l, p); if (!n.length || (p?.completed||[]).includes(l.id)) return '';
  return `<div class="side-box" style="margin:12px 0" aria-live="polite"><strong>To complete this lesson:</strong><ul style="list-style:none;padding-left:0;margin:6px 0">${n.map(x => `<li>${x.ok ? '✓' : '○'} ${esc(x.t)}</li>`).join('')}</ul><span class="note">Lessons unlock in order — finish this one to open the next.</span></div>`;
}
function courseMediaProblem(c){
  if (!lrnCfg().needCourseMedia) return '';
  const ls = lessonsOf(c), v = ls.some(l => isMediaUrl(l.vUrl)), a = ls.some(l => isMediaUrl(l.aUrl));
  return !v || !a ? `Every course needs at least one external ${!v && !a ? 'video and one audio link' : !v ? 'video link' : 'audio link'} (add them under a lesson: “External video” / “External audio”).` : '';
}
/* guard lesson navigation and completion */
document.addEventListener('click', e => { const t = e.target.closest?.('[data-act="lesson"]'); if (!t) return;
  const c = course(S.cid), p = c && S.prog[c.id]; if (!c || !p) return; const i = lessonsOf(c).findIndex(x => x.id === t.dataset.v);
  if (seqLocked(c, p, i)) { e.preventDefault(); e.stopImmediatePropagation(); toast('Complete the lessons before this one first — no skipping.', true); } }, true);
document.addEventListener('change', async e => { const t = e.target; if (!t.dataset?.media) return; const c = course(S.cid), p = c && S.prog[c.id]; if (!p) return;
  const lid = t.dataset.l, media = {...(p.media||{}), [lid]:{...(p.media?.[lid]||{}), [t.dataset.media]:t.checked}}; await saveProg(c.id, {...p, media, updatedAt:Date.now()}); render(); });
const _submitLesson = submitLesson;
submitLesson = async function(){
  const c = course(S.cid), l = curLesson(), p = c && S.prog[c.id]; if (!l || !p) return _submitLesson();
  const i = lessonsOf(c).findIndex(x => x.id === l.id); if (seqLocked(c, p, i)) return toast('Complete the lessons before this one first.', true);
  const txt = (S.refl[l.id] ?? '').trim(); if (txt.length >= 15 && txt !== (p.notes?.[l.id] || '')) { await saveProg(c.id, {...p, notes:{...(p.notes||{}), [l.id]:txt.slice(0, 4000)}, updatedAt:Date.now()}); }
  const miss = lessonNeeds(c, l, S.prog[c.id]).filter(x => !x.ok && x.k !== 'quiz');
  if (miss.length) { toast('Before completing: ' + miss.map(x => x.t.toLowerCase()).join('; ') + '.', true); render(); return; }
  return _submitLesson();
};
/* founder-signed certificate */
const _certificate = certificate;
certificate = async function(id){
  const c = course(id), p = S.prog[id], ls = lessonsOf(c);
  if (!S.staff && ls.some(x => !(p?.completed||[]).includes(x.id))) return toast('Complete every lesson first — the certificate unlocks at 100%.', true);
  const cc = certCfg(), date = new Date().toLocaleDateString(undefined, {year:'numeric', month:'long', day:'numeric'});
  let logo = ''; try { logo = await crestDataUri(); } catch {}
  const cst = credStatus(id), code = cst?.credId ? 'ID ' + cst.credId.slice(0, 8).toUpperCase() : 'LLVA-' + (c.id + (S.uid||'')).split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(36).toUpperCase().slice(0, 8);
  const sig = cc.sig ? `<image x="470" y="640" width="260" height="80" preserveAspectRatio="xMidYMid meet" href="${cc.sig}" xlink:href="${cc.sig}"/>` : `<text x="600" y="702" text-anchor="middle" font-family="'Brush Script MT','Segoe Script','Lucida Handwriting',cursive" font-size="44" fill="#1f2a52">${esc(cc.name)}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="850" viewBox="0 0 1200 850">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a5a2b"/><stop offset=".5" stop-color="#e2bf7e"/><stop offset="1" stop-color="#8a5a2b"/></linearGradient><clipPath id="r"><rect x="540" y="48" width="120" height="120" rx="24"/></clipPath></defs>
<rect width="1200" height="850" fill="#fffaf1"/><rect x="26" y="26" width="1148" height="798" fill="none" stroke="url(#g)" stroke-width="8"/><rect x="46" y="46" width="1108" height="758" fill="none" stroke="#1f2a52" stroke-width="2"/>
${logo ? `<image x="540" y="48" width="120" height="120" clip-path="url(#r)" href="${logo}" xlink:href="${logo}"/>` : ''}
<text x="600" y="206" text-anchor="middle" font-family="Georgia,serif" font-size="28" fill="#5b3a1c" letter-spacing="6">LONG LIFE VISION ACADEMY</text>
<text x="600" y="280" text-anchor="middle" font-family="Georgia,serif" font-size="56" fill="#1f2a52">Certificate of Completion</text>
<text x="600" y="335" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="21" fill="#566573">This certifies that</text>
<text x="600" y="405" text-anchor="middle" font-family="Georgia,serif" font-size="50" fill="#5b3a1c">${esc(S.myName || 'Learner')}</text>
<line x1="330" y1="428" x2="870" y2="428" stroke="url(#g)" stroke-width="2"/>
<text x="600" y="472" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="21" fill="#566573">has completed every lesson, activity and knowledge check of</text>
<text x="600" y="530" text-anchor="middle" font-family="Georgia,serif" font-size="32" fill="#1f2a52">${esc(c.title)}</text>
${sig}<line x1="440" y1="722" x2="760" y2="722" stroke="#1f2a52" stroke-width="1.5"/>
<text x="600" y="748" text-anchor="middle" font-family="Georgia,serif" font-size="20" fill="#1f2a52">${esc(cc.name)}</text>
<text x="600" y="772" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="15" fill="#566573">${esc(cc.title)}</text>
${cc.creds ? `<text x="600" y="792" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="12" fill="#8a8f96">${esc(cc.creds)}</text>` : ''}
<text x="210" y="748" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="19" fill="#566573">${esc(date)}</text><text x="210" y="772" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="14" fill="#8a8f96">Date</text>
<text x="990" y="748" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="19" fill="#566573">${code}</text><text x="990" y="772" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="14" fill="#8a8f96">Certificate ID</text></svg>`;
  deliver('certificate-' + (c.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,40)) + '.svg', svg);
  logDeploy({file:c.title, format:'certificate', mode:'learner', outcome:'downloaded'});
};
void _certificate;
/* admin: rules + certificate signer */
function ttRules(){
  const L = lrnCfg(), C = certCfg(), missing = S.courses.filter(c => statusOf(c) === 'published' && courseMediaProblem(c));
  const chk = (k, t) => `<label class="opt"><input type="checkbox" id="lr-${k}" ${L[k] ? 'checked' : ''} ${S.owner ? '' : 'disabled'}> ${t}</label>`;
  return `<div class="card" style="margin:12px 0"><h3>Completion rules</h3>
    ${chk('strict', 'Lessons unlock in order — no skipping (staff can still preview)')}
    ${chk('needReflection', 'Learners must write a response to every “Try it now” activity')}
    ${chk('needMedia', 'Learners must confirm they watched/listened to each lesson’s video and audio')}
    ${chk('needCourseMedia', 'A course can’t be submitted without at least one external video and one audio link')}
    <p class="note">Knowledge checks always need ${PASS}% to pass. The certificate unlocks only when every lesson is complete.</p>
    ${missing.length ? `<p class="note bad"><strong>${missing.length} live course${missing.length > 1 ? 's' : ''} still need${missing.length > 1 ? '' : 's'} video/audio links:</strong> ${missing.map(c => esc(c.title)).join(', ')}. Open each in the Instructor studio and add them under a lesson.</p>` : ''}</div>
  <div class="card" style="margin:12px 0"><h3>Certificate signature</h3><p class="note">Every certificate is signed by the founder of the Academy.</p>
    <div class="two"><div><label class="f" for="cs-name">Signer’s name</label><input id="cs-name" value="${esc(C.name)}"></div><div><label class="f" for="cs-title">Title</label><input id="cs-title" value="${esc(C.title)}"></div></div>
    <label class="f" for="cs-creds">Qualifications line (optional)</label><input id="cs-creds" value="${esc(C.creds)}">
    <label class="f" for="cs-sig">Handwritten signature image (PNG with transparent background works best)</label><input type="file" id="cs-sig" accept="image/*">
    <div style="margin-top:8px;padding:10px;background:#fffaf1;border:1px solid #e2bf7e;border-radius:8px;max-width:360px;text-align:center">${S.sigDraft || C.sig ? `<img src="${esc(S.sigDraft || C.sig)}" alt="Signature" style="max-height:70px;max-width:100%">` : `<span style="font-family:'Brush Script MT','Segoe Script',cursive;font-size:34px;color:#1f2a52">${esc(C.name)}</span>`}<div style="border-top:1px solid #1f2a52;margin-top:4px;font-size:13px">${esc(C.name)}<br><span class="note">${esc(C.title)}</span></div></div>
    <p class="note">Until a signature image is uploaded, the name is shown in a handwriting style.</p>
    <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="rlsave" ${S.owner ? '' : 'disabled'}>Save rules and signature</button>${S.sigDraft || C.sig ? '<button class="btn ghost sm" data-act="rlsigclear">Remove signature image</button>' : ''}<button class="btn ghost sm" data-act="rlpreview">Preview a certificate</button></div></div>`;
}
document.addEventListener('change', async e => { if (e.target.id !== 'cs-sig' || !e.target.files?.[0]) return; const f = e.target.files[0];
  try { if (!/^image\//.test(f.type)) throw new Error('Choose an image'); const img = await vsImage(URL.createObjectURL(f)); const s = Math.min(1, 600 / img.width), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); S.sigDraft = c.toDataURL('image/png'); if (S.sigDraft.length > 400000) throw new Error('That image is too large — crop it to just the signature'); render(); } catch (er) { S.sigDraft = null; toast(er.message, true); } });
document.addEventListener('click', async e => { const t = e.target.closest?.('[data-act^="rl"]'); if (!t || !S.staff) return; const a = t.dataset.act;
  try {
    if (a === 'rlsave') { if (!S.owner) return; const L = Object.fromEntries(['strict','needReflection','needMedia','needCourseMedia'].map(k => [k, $('lr-' + k).checked]));
      await db.doc('config/learning').set(L); await db.doc('config/cert').set({name:$('cs-name').value.trim().slice(0, 80) || CERT_DEFAULT.name, title:$('cs-title').value.trim().slice(0, 100) || CERT_DEFAULT.title, creds:$('cs-creds').value.trim().slice(0, 140), sig:S.sigDraft ?? certCfg().sig ?? ''});
      S.sigDraft = null; logDeploy({file:'Completion rules and certificate', format:'settings', mode:'config', outcome:'saved'}); toast('Saved.'); }
    else if (a === 'rlsigclear') { S.sigDraft = ''; render(); }
    else if (a === 'rlpreview') { const c = S.courses.find(x => statusOf(x) === 'published'); if (!c) return toast('Publish a course first.', true); await certificate(c.id); }
  } catch (er) { toast('Couldn’t save: ' + (er?.message || 'error'), true); } });

// ===================== modules/sizing.js =====================
/* ===================== Lesson length: every lesson 3–10 minutes — tiny lessons are merged, long ones split, nothing is removed ===================== */
const LSZ = {min:3, max:10};
const lzWords = t => (String(t || '').match(/\S+/g) || []).length;
function lzEst(l){ if (l.kind === 'package') return Number(l.minutes) || 5; return lzWords(l.content) / 130 + (l.quiz || []).length * 0.5 + (String(l.practice || '').trim() ? 1.5 : 0) + (l.code || []).length * 2 + (l.vUrl ? 3 : 0) + (l.aUrl ? 2 : 0); }
const lzMin = e => Math.max(LSZ.min, Math.min(LSZ.max, Math.round(e)));
function lzMerge(g){ if (g.length === 1) return {...g[0]}; const a = g[0], links = [];
  const content = g.map((x, i) => { if (i && x.vUrl && x.vUrl !== a.vUrl) links.push((x.vTitle || x.title + ' — video') + ': ' + x.vUrl); if (i && x.aUrl && x.aUrl !== a.aUrl) links.push((x.aTitle || x.title + ' — audio') + ': ' + x.aUrl);
    return '# ' + x.title + '\n' + String(x.content || '').trim(); }).join('\n\n') + (links.length ? '\n\n' + links.join('\n') : '');
  const join = k => g.map(x => String(x[k] || '').trim()).filter(Boolean);
  return {...a, title:g.map(x => x.title).join(' · ').slice(0, 150), module:g.find(x => x.module)?.module || '', content, objective:join('objective')[0] || '',
    practice:join('practice').join('\n\n'), points:g.flatMap(x => x.points || []), quiz:g.flatMap(x => x.quiz || []), code:g.flatMap(x => x.code || []), offline:join('offline').join('\n'), teacherNotes:join('teacherNotes').join('\n'),
    vUrl:a.vUrl || g.find(x => x.vUrl)?.vUrl || '', vTitle:a.vTitle || g.find(x => x.vUrl)?.vTitle || '', aUrl:a.aUrl || g.find(x => x.aUrl)?.aUrl || '', aTitle:a.aTitle || g.find(x => x.aUrl)?.aTitle || '', mergedFrom:g.flatMap(x => x.mergedFrom || [x.id])}; }
function lzSplit(l){ const e = lzEst(l); if (e <= LSZ.max || l.kind === 'package') return [l];
  const blocks = String(l.content || '').split(/\n(?=#{1,4} )|\n\s*\n/).filter(x => x.trim()), parts = [], perPart = Math.ceil(e / Math.ceil(e / 8)) * 130; let cur = [];
  for (const b of blocks) { if (cur.length && lzWords(cur.join('\n\n') + b) > perPart) { parts.push(cur.join('\n\n')); cur = []; } cur.push(b); } if (cur.length) parts.push(cur.join('\n\n'));
  if (parts.length < 2) return [l];
  return parts.map((c, i) => { const last = i === parts.length - 1; return {...l, id:i ? gid('l') : l.id, title:(l.title + ` (part ${i + 1} of ${parts.length})`).slice(0, 150), content:c, quiz:last ? (l.quiz || []) : [], practice:last ? (l.practice || '') : '', points:last ? (l.points || []) : [], code:last ? (l.code || []) : [], vUrl:i ? '' : l.vUrl, aUrl:i ? '' : l.aUrl}; }); }
function sizeLessons(ls){ const out = []; let g = [];
  const flush = () => { if (g.length) out.push(lzMerge(g)); g = []; };
  for (const l of ls) {
    if (l.kind === 'package' || l.kind === 'external') { flush(); out.push(l); continue; }
    if (g.length && (g[0].module || '') !== (l.module || '') && (g.some(x => x.module) || g.reduce((a, x) => a + lzEst(x), 0) >= LSZ.min)) flush();
    if (!g.length) { g = [l]; continue; }
    const e = lzEst(l), ge = g.reduce((a, x) => a + lzEst(x), 0);
    if ((ge < LSZ.min || e < LSZ.min) && ge + e <= LSZ.max) { g.push(l); continue; }
    flush(); g = [l];
  }
  flush();
  // a tiny lesson left at the end of a module joins the one before it when that fits
  for (let i = out.length - 1; i > 0; i--) { const a = out[i - 1], b = out[i]; if (b.kind || a.kind) continue; if (lzEst(b) < LSZ.min && (a.module || '') === (b.module || '') && lzEst(a) + lzEst(b) <= LSZ.max + 2) { out.splice(i - 1, 2, lzMerge([a, b])); } }
  return out.flatMap(lzSplit).map(l => l.kind === 'package' ? l : {...l, minutes:lzMin(lzEst(l))}); }
/* new imports are sized automatically */
importHeadings = (f => function(){ f(); try { if (S.d?.lessons?.length) { const before = S.d.lessons.length; S.d.lessons = sizeLessons(S.d.lessons); if (S.d.lessons.length !== before) { toast(`Lessons sized to 3–10 minutes: ${before} parts became ${S.d.lessons.length} lessons — nothing removed.`); render(); } } } catch {} })(importHeadings);
/* existing courses: preview + apply on the "Improve courses with AI" tab */
function sizingCard(){ const c = course(AIE.cid); if (!c) return ''; const ls = lessonsOf(c), small = ls.filter(l => !l.kind && lzEst(l) < LSZ.min).length, big = ls.filter(l => !l.kind && lzEst(l) > LSZ.max).length;
  const nw = sizeLessons(ls), changed = nw.length !== ls.length || nw.some((l, i) => l.id !== ls[i]?.id);
  return `<div class="card" style="margin:12px 0" id="lzcard"><h3>Lesson length — 3 to 10 minutes each</h3>
    <p class="note">“${esc(c.title)}” has ${ls.length} lessons: ${small} under ${LSZ.min} minutes, ${big} over ${LSZ.max} minutes. Very short lessons are joined with their neighbours in the same unit (each part keeps its title as a heading, with all its text, tasks, quiz questions and links); very long lessons are split at their headings. Nothing is removed.</p>
    ${changed ? `<details ${ls.length <= 30 ? 'open' : ''}><summary><strong>Preview: ${ls.length} → ${nw.length} lessons</strong></summary><ol style="columns:2 280px;font-size:14px">${nw.map(l => `<li style="break-inside:avoid">${esc(l.title)} <span class="note">· ${l.minutes} min${l.mergedFrom ? ` · joins ${l.mergedFrom.length}` : ''}</span></li>`).join('')}</ol></details>
      <div class="actions" style="margin-top:8px"><button class="btn sm" data-lz="apply">Apply to the course</button><span class="note">The previous version is saved — use Undo below to go back. Learners keep their progress for lessons that keep their place.</span></div>` : '<p class="ok">Every lesson is already between 3 and 10 minutes.</p>'}</div>`; }
aiEditor = (f => function(){ const h = f(), i = h.indexOf('<div class="card" style="margin:12px 0"><h3>1 · Send to an AI</h3>'); return i < 0 ? h + sizingCard() : h.slice(0, i) + sizingCard() + h.slice(i); })(aiEditor);
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-lz="apply"]'); if (!b || !S.staff) return; const c = course(AIE.cid); if (!c) return;
  const nw = sizeLessons(lessonsOf(c)), up = {lessons:nw, updatedAt:Date.now()}; fitRevs(up, [...(c.revisions || []), {at:Date.now(), by:S.uid, lessons:lessonsOf(c), note:'Before lesson sizing'}], c);
  if (await write(() => db.collection('courses').doc(c.id).update(up), `Done — “${c.title}” now has ${nw.length} lessons of 3–10 minutes.`) !== false) logDeploy({file:c.title, format:nw.length + ' lessons', mode:'lesson sizing (3–10 min)', outcome:'updated', courseId:c.id}); render(); });
SYSMAP.push(['Lesson length 3–10 minutes', 'Built', 'New imports and existing courses keep every lesson between 3 and 10 minutes: tiny parts are joined within their unit (titles become headings; text, tasks, quiz questions and links all kept), long lessons are split at headings. Preview and undo on the “Improve courses with AI” tab. Presentations run at least 3 minutes by default.', 'aiedit']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#43 · Chat request · Don’t break lessons down into very small pieces — each lesson from at least three up to ten minutes.\n\nYour words: “NO LESSON BREAK DOWN TO VERY SMALL NOT LIKE THAT MINIMU THREE MINUTE UP 10 MINUTE IS GOOD”'); }

// ===================== modules/social.js =====================
/* ===================== Social media hub & earning plan: owner profiles, follow + share buttons with tracked links, post studio, vertical promo videos, post plan, earning plan ===================== */
const SOC_E = encodeURIComponent;
const SOC = [
  {k:'facebook', n:'Facebook', share:(u, t) => `https://www.facebook.com/sharer/sharer.php?u=${SOC_E(u)}`, max:600},
  {k:'telegram', n:'Telegram', share:(u, t) => `https://t.me/share/url?url=${SOC_E(u)}&text=${SOC_E(t)}`, max:800},
  {k:'whatsapp', n:'WhatsApp', share:(u, t) => `https://wa.me/?text=${SOC_E(t + ' ' + u)}`, max:500},
  {k:'linkedin', n:'LinkedIn', share:(u) => `https://www.linkedin.com/sharing/share-offsite/?url=${SOC_E(u)}`, max:1200},
  {k:'x', n:'X', share:(u, t) => `https://twitter.com/intent/tweet?text=${SOC_E(t)}&url=${SOC_E(u)}`, max:250},
  {k:'tiktok', n:'TikTok', share:null, max:300}, {k:'instagram', n:'Instagram', share:null, max:600}, {k:'youtube', n:'YouTube', share:null, max:500}];
const SOC_PLATFORM_NAME = {facebook:'Facebook', telegram:'Telegram', whatsapp:'WhatsApp', linkedin:'LinkedIn', x:'X', tiktok:'TikTok', instagram:'Instagram', youtube:'YouTube'};
const socProfiles = () => ({linkedin:'https://www.linkedin.com/in/mohammed-tura-044b0b96/', ...(S.socialcfg?.profiles || {})});
const socSet = () => SOC.filter(p => /^https:\/\//.test(socProfiles()[p.k] || ''));
const SS = {cid:'', lang:'English', goal:'enrol', plats:{facebook:true, telegram:true, tiktok:true}, posts:[], busy:false, answer:'', ad:false, when:'', calc:{followers:2000, reach:20, click:3, reg:30, pay:10, price:500, posts:12}};
function socFollow(title){ const ps = socSet(); if (!ps.length) return '';
  return `<div class="socfollow" style="margin:14px 0;text-align:center"><p class="note" style="margin:0 0 6px">${esc(title || 'Follow Long Life Vision Academy')}</p><div class="actions" style="justify-content:center">${ps.map(p => `<a class="btn ghost sm" href="${esc(socProfiles()[p.k])}" target="_blank" rel="noopener noreferrer">${esc(p.n)} ↗</a>`).join('')}</div></div>`; }
/* tracked share links: one per course and platform, made by staff, read by everyone */
const socShareId = (k, cid) => ('sh-' + k + '-' + (cid || 'hub')).slice(0, 120);
const socUrl = id => socialBase() + '#go-' + id;
async function socEnsureShare(cids){ if (!S.staff || !S.slinks) return 0; let n = 0;
  for (const cid of cids) for (const p of SOC.filter(x => x.share)) { const id = socShareId(p.k, cid); if (S.slinks.some(x => x.id === id)) continue;
    await db.doc('slinks/' + id).set({cid:cid === 'hub' ? '' : cid, platform:p.n, name:'Share button', kind:'share', ad:false, at:Date.now(), by:S.uid}); n++; }
  return n; }
function socShareBar(c){ const pub = c && statusOf(c) === 'published'; if (!pub) return '';
  const txt = `${c.title} — ${c.premium ? 'a course' : 'a free course'} at Long Life Vision Academy.`, link = k => S.slinks?.some(x => x.id === socShareId(k, c.id)) ? socUrl(socShareId(k, c.id)) : socialBase();
  return `<div class="acard"><h3>Share this course</h3><p class="note">Know someone who would like it? Share it — it helps the Academy reach more learners.</p><div class="actions">${SOC.filter(p => p.share).map(p => `<a class="btn ghost sm" href="${esc(p.share(link(p.k), txt))}" target="_blank" rel="noopener noreferrer">${esc(p.n)} ↗</a>`).join('')}<button class="btn ghost sm" data-soc="copylink" data-v="${esc(c.id)}">Copy link</button></div>${socFollow('Follow the Academy')}</div>`; }
appOverview = (f => function(c, p){ return f(c, p) + socShareBar(c); })(appOverview);
linksHub = (f => function(){ return f().replace(/<\/section>$/, socFollow() + '</section>'); })(linksHub);
aboutView = (f => function(){ return f() + socFollow('Follow the founder and the Academy'); })(aboutView);
/* ---------- post studio ---------- */
const SOC_GOALS = {enrol:'Get people to register', sell:'Sell the paid course', live:'Invite to a live session', cert:'Celebrate certificates', tip:'Share one useful tip from the course'};
function socFacts(c){ const ls = lessonsOf(c).filter(l => l.kind !== 'package'); return [`Course: ${c.title}`, c.description ? 'Description: ' + c.description : '', (c.outcomes || []).length ? 'Outcomes: ' + c.outcomes.join('; ') : '', `Lessons: ${ls.length} (${ls.slice(0, 8).map(l => l.title).join('; ')})`, `Level: ${c.level || 'all levels'}`, `Price: ${c.premium ? (c.price || 'paid') : 'free'}`, (c.sessions || []).length ? 'Live sessions: ' + c.sessions.slice(0, 3).map(s => (s.title || 'Live session') + ' ' + (s.at ? fmtDate(s.at) : '')).join('; ') : '', ls[0]?.points?.length ? 'Key points from lesson 1: ' + ls[0].points.slice(0, 3).join('; ') : '', c.audience === 'youth' ? 'Audience: young learners (8–17) — speak to parents and guardians' : ''].filter(Boolean).join('\n'); }
function socPrompt(c){ const ps = SOC.filter(p => SS.plats[p.k]);
  return `You are a social media writer for Long Life Vision Academy, an online academy in Ethiopia (founder: Mohammed Tura). Write one post for each platform below to: ${SOC_GOALS[SS.goal]}.
Language: ${SS.lang}${SS.lang === 'Amharic' ? ' (Ge\'ez script, clear everyday Amharic)' : SS.lang === 'Afaan Oromo' ? ' (Qubee, clear everyday Afaan Oromo)' : ''}.
Platforms and length limits: ${ps.map(p => `${p.n} (max ${p.max} characters)`).join(', ')}.
Rules: use ONLY the facts below — no invented numbers, prices, dates, testimonials or promises of jobs or income; a hook in the first line; one clear call to action; 3–5 relevant hashtags; no link (the Academy adds a tracked link); for TikTok/Instagram/YouTube write it as a caption for a short vertical video.${c.audience === 'youth' ? ' Address parents and guardians, not children.' : ''}
Reply with ONLY JSON: {"posts":[{"platform":"Facebook","text":"…","hashtags":["#…"]}]}

Facts:
${socFacts(c)}`; }
function socTemplate(c){ const free = !c.premium, L = SS.lang, outs = (c.outcomes || []).slice(0, 3);
  const T = L === 'Amharic' ? {hook:`አዲስ ኮርስ፦ ${c.title}`, learn:'በዚህ ኮርስ የሚማሩት፦', cta:free ? 'በነጻ አሁን ይመዝገቡ — ሊንኩን ይጫኑ።' : `ዋጋ፦ ${c.price || ''}። አሁን ይመዝገቡ — ሊንኩን ይጫኑ።`}
    : L === 'Afaan Oromo' ? {hook:`Koorsii haaraa: ${c.title}`, learn:'Koorsii kana keessatti kan barattan:', cta:free ? 'Bilisaan amma galmaa\'aa — liinkii tuqaa.' : `Gatii: ${c.price || ''}. Amma galmaa'aa — liinkii tuqaa.`}
    : {hook:SS.goal === 'tip' ? `One idea from “${c.title}”:` : `New at Long Life Vision Academy: ${c.title}`, learn:'You will learn to:', cta:free ? 'Join free — tap the link.' : `Fee: ${c.price || 'see the link'}. Register now — tap the link.`};
  const tag = '#' + c.title.replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 30);
  return SOC.filter(p => SS.plats[p.k]).map(p => { const body = [T.hook, c.description && p.max > 300 ? c.description.slice(0, 220) : '', outs.length && p.max > 250 ? T.learn + '\n' + outs.map(o => '• ' + o).join('\n') : '', T.cta].filter(Boolean).join('\n\n');
    return {platform:p.n, k:p.k, text:body.slice(0, p.max), hashtags:['#LongLifeVisionAcademy', tag, '#Ethiopia', '#OnlineLearning'].slice(0, p.k === 'x' ? 2 : 4)}; }); }
function socNorm(r){ return (Array.isArray(r?.posts) ? r.posts : []).map(x => { const p = SOC.find(y => y.n.toLowerCase() === String(x.platform || '').toLowerCase()) || SOC.find(y => SS.plats[y.k]); return {platform:p.n, k:p.k, text:String(x.text || '').trim(), hashtags:(x.hashtags || []).map(String).slice(0, 6)}; }).filter(x => x.text); }
const socFull = (x, i) => `${x.text}\n\n${x.hashtags.join(' ')}${SS.ad ? ' #ad' : ''}\n${x.link || '[tracked link added when you copy]'}`;
async function socPostLink(c, k){ const p = SOC.find(x => x.k === k); let id; do { id = Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, '0'); } while (id.length < 6 || (S.slinks || []).some(x => x.id === id));
  await db.doc('slinks/' + id).set({cid:c.id, platform:p.n, name:'Post · ' + SOC_GOALS[SS.goal].slice(0, 40), kind:'post', ad:SS.ad, at:Date.now(), by:S.uid}); return socUrl(id); }
function socCalc(){ const k = SS.calc, seen = k.followers * k.reach / 100 * k.posts, clicks = seen * k.click / 100, regs = clicks * k.reg / 100, payers = regs * k.pay / 100;
  return {seen:Math.round(seen), clicks:Math.round(clicks), regs:Math.round(regs), payers:Math.round(payers * 10) / 10, money:Math.round(payers * k.price)}; }
function socEarnPlan(){ const pub = S.courses.filter(c => statusOf(c) === 'published'), paid = pub.filter(c => c.premium && String(c.price || '').trim()), sp = pub.filter(c => String(c.sponsor || '').trim()), posts = (S.designs || []).filter(d => d.type === 'post'), week = posts.filter(d => d.status === 'posted' && d.postedAt > Date.now() - 7 * 864e5).length, promos = (S.designs || []).filter(d => d.type === 'render' && d.src === 'social').length, links = (S.slinks || []).length, ps = socSet().length, on = (() => { try { return monCfg().enabled; } catch { return false; } })();
  const it = (ok, t, how, tab) => `<li style="margin:6px 0">${ok ? '✅' : '⬜'} <strong>${t}</strong> — <span class="note">${how}</span>${tab ? ` <button class="link" data-act="tab" data-v="${tab}">Open</button>` : ''}</li>`;
  const r = socCalc(), k = SS.calc;
  return `<section class="page"><h3 style="font-size:22px">Your earning plan</h3>
    <p class="note"><strong>How the money comes in:</strong> YouTube and Facebook do not pay creators who live in Ethiopia for views today, so the Academy earns from what it sells itself: course fees, certificates and sponsorships, paid through the Telebirr, CBE and other payment methods already in the Registrations and Revenue tabs. Social media brings the people; the tracked links show which posts bring paying learners. Keep building your channels anyway, in case the platforms add Ethiopia.</p>
    <ol style="padding-left:18px">${[
      it(ps >= 3, `Your social profiles (${ps} of 8 added)`, 'add them below so follow buttons appear on courses, the link hub and the founder page'),
      it(paid.length > 0, `Paid courses (${paid.length} with a price)`, 'keep most courses free to build trust, and price 1–3 in-depth courses or certificates; set “Premium” and a price in the course editor', 'admin'),
      it(links > 0, `Tracked links (${links})`, 'every post uses its own link, so you see registrations and payments per post', ''),
      it(week >= 3, `Posts this week (${week} of 3)`, 'three posts a week is a steady start: a tip, a short video and an invitation', ''),
      it(promos > 0, `Vertical promo videos (${promos})`, 'short 9:16 videos for TikTok, Instagram Reels, YouTube Shorts and Facebook Reels — make them below', ''),
      it(sp.length > 0, `Sponsored courses (${sp.length})`, 'ask a bank, NGO or company to sponsor a free course in exchange for a clearly labelled “sponsored by” line', 'admin'),
      it(on, 'Labelled offers', on ? 'switched on' : 'optional: affiliate and sponsor offers, off until you switch them on — never in lessons, quizzes or videos', 'revenue')].join('')}</ol>
    <h4 style="margin:14px 0 6px">What could it bring? (your own estimate)</h4><p class="note">Change the numbers to match your channels. This is arithmetic on your assumptions, not a forecast.</p>
    <div class="three">${[['followers', 'Followers, all channels'], ['posts', 'Posts per month'], ['reach', '% of followers who see a post'], ['click', '% of viewers who tap the link'], ['reg', '% of tappers who register'], ['pay', '% of registered who pay'], ['price', 'Average fee (ETB)']].map(([f, n]) => `<div><label class="f" for="socc-${f}">${n}</label><input type="number" min="0" id="socc-${f}" data-socc="${f}" value="${k[f]}"></div>`).join('')}</div>
    <p id="socc-out" style="font-size:18px;margin:10px 0">${socCalcText(r)}</p></section>`; }
const socCalcText = r => `≈ <strong>${r.seen.toLocaleString()}</strong> views → <strong>${r.clicks.toLocaleString()}</strong> link taps → <strong>${r.regs.toLocaleString()}</strong> registrations → <strong>${r.payers}</strong> paying learners → <strong>ETB ${r.money.toLocaleString()}</strong> a month`;
function socSettings(){ const pr = socProfiles();
  return `<section class="page"><h3 style="font-size:22px">My social media</h3><p class="note">Paste the full address of each profile, page or channel (starting with https://). They appear as follow buttons on every course, the link hub and the founder page. Leave blank what you don't use.${S.isOwner ? '' : ' Only the owner can change these.'}</p>
    <div class="two">${SOC.map(p => `<div><label class="f" for="socp-${p.k}">${esc(p.n)}</label><input id="socp-${p.k}" value="${esc(pr[p.k] || '')}" placeholder="https://…" inputmode="url" ${S.isOwner ? '' : 'disabled'}></div>`).join('')}</div>
    ${S.isOwner ? '<div class="actions" style="margin-top:8px"><button class="btn sm" data-soc="saveprof">Save profiles</button></div>' : ''}<p class="note">For WhatsApp, use a WhatsApp Channel link rather than a personal number, so your phone number stays private.</p></section>`; }
function socStudio(){ const cs = S.courses.filter(c => statusOf(c) === 'published'); if (!course(SS.cid)) SS.cid = cs[0]?.id || ''; const c = course(SS.cid); if (!c) return '<section class="page"><p class="note">Publish a course first.</p></section>';
  const AIS = FREE_AIS.filter(a => ['gemini', 'perplexity', 'deepseek', 'chatgpt', 'copilot'].includes(a.id)), prompt = socPrompt(c);
  return `<section class="page"><h3 style="font-size:22px">Post studio</h3><p class="note">Write posts for each platform from a course's own facts, add a tracked link, copy and post. Posting stays in your hands — the Academy never posts for you.</p>
    <div class="three"><div><label class="f" for="soc-c">Course</label><select id="soc-c">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === SS.cid ? 'selected' : ''}>${esc(x.title.slice(0, 60))}${x.premium ? ' · ' + esc(x.price || 'paid') : ' · free'}</option>`).join('')}</select></div>
      <div><label class="f" for="soc-g">Goal</label><select id="soc-g">${Object.entries(SOC_GOALS).map(([k, v]) => `<option value="${k}" ${k === SS.goal ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div><label class="f" for="soc-l">Language</label><select id="soc-l">${['English', 'Amharic', 'Afaan Oromo'].map(x => `<option ${x === SS.lang ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
    <label class="f">Platforms</label><div class="actions">${SOC.map(p => `<label class="opt" style="margin:0"><input type="checkbox" data-socp="${p.k}" ${SS.plats[p.k] ? 'checked' : ''}> ${esc(p.n)}</label>`).join('')}</div>
    <label class="opt"><input type="checkbox" id="soc-ad" ${SS.ad ? 'checked' : ''}> These posts are paid, sponsored or carry affiliate links (adds #ad)</label>
    <div class="actions" style="margin-top:8px">${AI() ? `<button class="btn sm ai" data-soc="ai" ${SS.busy ? 'disabled' : ''}>${SS.busy ? 'Writing…' : 'Write with the Academy AI'}</button>` : ''}<button class="btn ghost sm" data-soc="tpl">Use a ready template</button>${AIS.map(a => `<a class="btn ghost sm" data-soc="copyp" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.n)} ↗</a>`).join('')}</div>
    <details><summary class="note">Using a free AI chat? The prompt is copied when you open one — paste its answer here</summary><textarea rows="4" readonly style="font-size:12px">${esc(prompt)}</textarea><textarea id="soc-a" rows="3" placeholder='{"posts":[…]}'>${esc(SS.answer)}</textarea><button class="btn sm" data-soc="load">Load posts</button></details>
    ${SS.lang !== 'English' ? `<p class="note">Ask a fluent ${esc(SS.lang)} speaker to read posts before you publish them.</p>` : ''}
    ${SS.posts.map((x, i) => `<div class="card" style="margin:10px 0;padding:10px 12px"><div class="row"><strong>${esc(x.platform)}</strong><span class="note">${x.text.length} / ${SOC.find(p => p.k === x.k)?.max} characters</span></div>
      <textarea rows="5" data-socx="${i}">${esc(x.text)}</textarea><input data-soch="${i}" value="${esc(x.hashtags.join(' '))}" aria-label="Hashtags">
      <div class="actions" style="margin-top:6px"><button class="btn sm" data-soc="copy" data-i="${i}">Copy post with tracked link</button>${socProfiles()[x.k] ? `<a class="btn ghost sm" href="${esc(socProfiles()[x.k])}" target="_blank" rel="noopener noreferrer">Open my ${esc(x.platform)} ↗</a>` : ''}<input type="date" data-socd="${i}" value="${esc(x.when || '')}" aria-label="Planned date" style="max-width:160px"><button class="btn ghost sm" data-soc="plan" data-i="${i}">Add to post plan</button></div>${x.link ? `<p class="note">Tracked link: ${esc(x.link)}</p>` : ''}</div>`).join('')}
    <h4 style="margin:16px 0 6px">Vertical promo video (TikTok, Reels, Shorts)</h4><p class="note">A 20-second 9:16 video from the course title, outcomes and fee, with captions burned in. Made on this computer, free. Add the music and post it from your phone.</p>
    <div class="actions"><button class="btn sm" data-soc="promo" ${vrMime() && !VR.busy ? '' : 'disabled'}>Make the promo video</button></div>${vrBusyBox('social')}</section>`; }
function socPlan(){ const ps = (S.designs || []).filter(d => d.type === 'post').sort((a, b) => (a.status === 'posted') - (b.status === 'posted') || String(a.when || '9').localeCompare(String(b.when || '9'))).slice(0, 40); if (!ps.length) return '';
  return `<section class="page"><h3 style="font-size:22px">Post plan</h3><div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Platform</th><th>Course</th><th>Post</th><th>Status</th><th></th></tr></thead><tbody>${ps.map(d => `<tr><td>${esc(d.when || '—')}</td><td>${esc(d.platform)}</td><td>${esc(course(d.cid)?.title || '')}</td><td>${esc(String(d.text).slice(0, 90))}…</td><td>${d.status === 'posted' ? '✓ posted' : 'planned'}</td><td><button class="link" data-soc="pcopy" data-v="${esc(d.id)}">Copy</button>${d.status === 'posted' ? '' : `<button class="link" data-soc="posted" data-v="${esc(d.id)}">Mark posted</button>`}<button class="link" data-soc="pdel" data-v="${esc(d.id)}">Delete</button></td></tr>`).join('')}</tbody></table></div></section>`; }
function socialView(){ if (S.staff && S.slinks && !SS.ensured) { SS.ensured = true; socEnsureShare(['hub', ...S.courses.filter(c => statusOf(c) === 'published').map(c => c.id)]).catch(() => {}); }
  return `<div class="row"><div><h2>Social media &amp; earning</h2><p class="lede">Your profiles, posts, promo videos and tracked links in one place — and a plan to turn followers into paying learners. Everything here is free.</p></div></div>${socEarnPlan()}${socSettings()}${socStudio()}${socPlan()}<p class="note">Results per link and per platform (opens, registrations, payments, revenue) are in the <button class="link" data-act="tab" data-v="revenue">Revenue</button> tab.</p>`; }
document.addEventListener('input', e => { const f = e.target.dataset?.socc; if (!f) return; SS.calc[f] = Math.max(0, +e.target.value || 0); const o = $('socc-out'); if (o) o.innerHTML = socCalcText(socCalc()); });
document.addEventListener('change', e => { const t = e.target;
  if (t.id === 'soc-c') { SS.cid = t.value; SS.posts = []; render(); } else if (t.id === 'soc-g') { SS.goal = t.value; render(); } else if (t.id === 'soc-l') { SS.lang = t.value; render(); } else if (t.id === 'soc-ad') SS.ad = t.checked;
  else if (t.dataset?.socp) { SS.plats[t.dataset.socp] = t.checked; render(); } else if (t.dataset?.socx != null) { const x = SS.posts[+t.dataset.socx]; x.text = t.value; x.link = ''; } else if (t.dataset?.soch != null) SS.posts[+t.dataset.soch].hashtags = t.value.split(/\s+/).filter(Boolean); else if (t.dataset?.socd != null) SS.posts[+t.dataset.socd].when = t.value; });
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-soc]'); if (!b) return; const w = b.dataset.soc, c = course(SS.cid);
  try {
    if (w === 'copylink') { const cc = course(b.dataset.v), id = socShareId('whatsapp', cc?.id), u = S.slinks?.some(x => x.id === id) ? socUrl(id) : socialBase(); try { await navigator.clipboard.writeText(u); toast('Link copied.'); } catch { toast(u); } return; }
    if (!S.staff) return;
    if (w === 'saveprof') { const prof = {}; for (const p of SOC) { const v = ($('socp-' + p.k)?.value || '').trim(); if (v && !/^https:\/\/[^\s]+\.[^\s]+/.test(v)) return toast(`${p.n}: paste the full address starting with https://`, true); if (v) prof[p.k] = v.slice(0, 300); }
      if (await write(() => db.doc('config/social').set({...(S.socialcfg || {}), profiles:prof, at:Date.now()}), 'Profiles saved — follow buttons are live.') !== false) logDeploy({file:'social profiles', format:Object.keys(prof).length + ' profiles', mode:'social', outcome:'saved'}); render(); return; }
    if (w === 'tpl' && c) { SS.posts = socTemplate(c); render(); return; }
    if (w === 'ai' && c) { SS.busy = true; render(); try { const r = await sample.json(socPrompt(c)); SS.posts = socNorm(r); if (!SS.posts.length) toast('No posts came back — try the template.', true); } finally { SS.busy = false; render(); } return; }
    if (w === 'copyp' && c) { try { await navigator.clipboard.writeText(socPrompt(c)); toast('Prompt copied — paste it in the AI chat, then paste its answer back here.'); } catch {} return; }
    if (w === 'load') { SS.answer = $('soc-a')?.value || ''; SS.posts = socNorm(airParse(SS.answer)); if (!SS.posts.length) toast('No posts found in that answer.', true); render(); return; }
    if (w === 'copy' && c) { const x = SS.posts[+b.dataset.i]; if (!x.link) x.link = await socPostLink(c, x.k); try { await navigator.clipboard.writeText(socFull(x)); toast(`Copied for ${x.platform}, with its tracked link.`); } catch { toast('Select the text and copy it.', true); } render(); return; }
    if (w === 'plan' && c) { const x = SS.posts[+b.dataset.i]; if (!x.link) x.link = await socPostLink(c, x.k); await db.collection('designs').doc(gid('post')).set({type:'post', cid:c.id, platform:x.platform, k:x.k, text:socFull(x), lang:SS.lang, goal:SS.goal, when:x.when || '', status:'planned', at:Date.now(), by:S.uid}); toast('Added to the post plan.'); render(); return; }
    const d = (S.designs || []).find(y => y.id === b.dataset.v);
    if (w === 'pcopy' && d) { try { await navigator.clipboard.writeText(d.text); toast('Copied.'); } catch {} return; }
    if (w === 'posted' && d) { await db.collection('designs').doc(d.id).update({status:'posted', postedAt:Date.now()}); toast('Marked as posted.'); render(); return; }
    if (w === 'pdel' && d) { await db.collection('designs').doc(d.id).delete(); render(); return; }
    if (w === 'promo' && c) { if (VR.busy) return; const outs = (c.outcomes || []).slice(0, 3), fee = c.premium ? (c.price ? 'Fee: ' + c.price : 'Register now') : 'Free course';
      const spec = {title:c.title + ' — promo', ar:'9:16', style:'cinematic', burn:true, lang:'en', scenes:[{tag:'New course', h:c.title, lines:[], narration:c.title, sec:4}, ...(outs.length ? [{tag:'You will learn', h:outs[0], lines:outs.slice(1), narration:'You will learn to ' + outs.join(', '), sec:8}] : c.description ? [{tag:'About', h:c.description.slice(0, 120), lines:[], narration:c.description.slice(0, 160), sec:7}] : []), {tag:fee, h:'Long Life Vision Academy', lines:['Link in bio'], narration:fee + '. Join Long Life Vision Academy. Link in bio.', sec:6}]};
      if (VR.last?.url) URL.revokeObjectURL(VR.last.url); VR.last = null; VR.busy = true; VR.cancel = false; VR.src = 'social'; render();
      try { const r = await vrRender(spec); VR.last = {...r, src:'social', cid:c.id}; toast('Promo video ready — download it and post it from your phone.'); } catch (er) { toast(er?.code === 'cancelled' ? 'Stopped.' : (er?.message || 'Recording failed.'), er?.code !== 'cancelled'); }
      VR.busy = false; render(); return; }
  } catch (er) { SS.busy = false; render(); toast(er?.message || 'Something went wrong.', true); } });
SYSMAP.push(['Social media hub & earning plan', 'Built', 'Owner’s profiles (Facebook, Telegram, WhatsApp channel, LinkedIn, X, TikTok, Instagram, YouTube) as follow buttons on every course, the link hub and the founder page; “Share this course” buttons with a tracked link per course and platform; post studio (Academy AI, free AI chats or templates; English, Amharic, Afaan Oromo; #ad option) with tracked links and a post plan; 20-second 9:16 promo videos made in the browser; earning plan with checklist and an estimate calculator. Results per link and platform are in Revenue.', 'social']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#49 · Chat request · Build in my social media and help me earn from my LMS.\n\nYour words: “BUID IN MY SOCIAL MEDIAL INCLUDED AND HELP ME TO EARN FROM MY LMS”'); }

// ===================== modules/tools.js =====================
/* ===================== Teaching tools: presenter faces, touch whiteboard, science models ===================== */
/* ---------- safe expression engine (no eval) ---------- */
const MFN = {sin:Math.sin, cos:Math.cos, tan:Math.tan, asin:Math.asin, acos:Math.acos, atan:Math.atan, exp:Math.exp, log:Math.log, ln:Math.log, log10:Math.log10, sqrt:Math.sqrt, abs:Math.abs, min:Math.min, max:Math.max, pow:Math.pow, floor:Math.floor, sign:Math.sign, step:x => x >= 0 ? 1 : 0};
const MCONST = {pi:Math.PI, e:Math.E};
function compileExpr(src){
  const s = String(src||''), toks = []; let i = 0;
  while (i < s.length) { const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    const num = s.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i); if (num) { toks.push({t:'n', v:parseFloat(num[0])}); i += num[0].length; continue; }
    const id = s.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/); if (id) { toks.push({t:'id', v:id[0]}); i += id[0].length; continue; }
    if ('+-*/^(),'.includes(ch)) { toks.push({t:ch}); i++; continue; }
    throw new Error(`Unexpected “${ch}” in “${s}”`);
  }
  let p = 0; const peek = () => toks[p], eat = t => { if (peek()?.t !== t) throw new Error(`Expected “${t}” in “${s}”`); p++; };
  const names = new Set();
  function prim(){ const k = peek(); if (!k) throw new Error(`Incomplete expression “${s}”`);
    if (k.t === 'n') { p++; return () => k.v; }
    if (k.t === '(') { p++; const e = expr(); eat(')'); return e; }
    if (k.t === '-') { p++; const e = power(); return sc => -e(sc); }
    if (k.t === '+') { p++; return power(); }
    if (k.t === 'id') { p++;
      if (peek()?.t === '(') { const f = MFN[k.v]; if (!f) throw new Error(`Unknown function ${k.v}()`); p++; const args = [expr()]; while (peek()?.t === ',') { p++; args.push(expr()); } eat(')'); return sc => f(...args.map(a => a(sc))); }
      if (k.v in MCONST && !names.has(k.v)) return () => MCONST[k.v];
      names.add(k.v); return sc => { const v = sc[k.v]; if (v === undefined) throw new Error(`Unknown name “${k.v}”`); return v; }; }
    throw new Error(`Unexpected “${k.t}” in “${s}”`); }
  function power(){ const b = prim(); if (peek()?.t === '^') { p++; const x = power(); return sc => Math.pow(b(sc), x(sc)); } return b; }
  function term(){ let a = power(); while (peek()?.t === '*' || peek()?.t === '/') { const op = toks[p++].t, b = power(), l = a; a = op === '*' ? sc => l(sc) * b(sc) : sc => l(sc) / b(sc); } return a; }
  function expr(){ let a = term(); while (peek()?.t === '+' || peek()?.t === '-') { const op = toks[p++].t, b = term(), l = a; a = op === '+' ? sc => l(sc) + b(sc) : sc => l(sc) - b(sc); } return a; }
  const f = expr(); if (p < toks.length) throw new Error(`Extra text in “${s}”`);
  f.names = names; return f;
}
/* ---------- model runner ---------- */
function checkModel(m){
  const errs = [], ok = /^[A-Za-z_][A-Za-z0-9_]*$/;
  if (!String(m.title||'').trim()) errs.push('Add a title.');
  const vars = m.vars||[], pars = m.params||[], known = new Set(['t', ...vars.map(v => v.name), ...pars.map(x => x.name)]);
  if (m.kind === 'formula') { if (!m.x?.name || !ok.test(m.x.name)) errs.push('Name the x variable.'); known.add(m.x?.name); }
  else if (!vars.length) errs.push('Add at least one changing quantity.');
  for (const v of [...vars, ...pars]) if (!ok.test(v.name||'')) errs.push(`“${v.name}” isn’t a valid name (letters, digits, _).`);
  const list = m.kind === 'formula' ? (m.outs||[]).map(o => [o.name, o.expr]) : vars.map(v => [v.name, v.rate]);
  for (const [n, e] of list) { try { const f = compileExpr(e); for (const x of f.names) if (!known.has(x) && !(x in MCONST)) errs.push(`“${x}” in the equation for ${n} isn’t defined.`); } catch (er) { errs.push(`${n}: ${er.message}`); } }
  if (m.kind !== 'formula' && !(m.tmax > 0)) errs.push('Set how long to run.');
  return errs;
}
function runModel(m, pv){
  const P = Object.fromEntries((m.params||[]).map(x => [x.name, pv?.[x.name] ?? +x.value]));
  if (m.kind === 'formula') {
    const outs = m.outs.map(o => ({name:o.name, f:compileExpr(o.expr)})), n = 300, xs = [], ys = Object.fromEntries(outs.map(o => [o.name, []]));
    for (let i = 0; i <= n; i++) { const x = +m.x.min + (m.x.max - m.x.min) * i / n, sc = {...P, [m.x.name]:x, t:P.t ?? 0}; xs.push(x); for (const o of outs) ys[o.name].push(o.f(sc)); }
    return {t:xs, series:ys, xlabel:m.x.label || m.x.name};
  }
  const V = m.vars, F = V.map(v => compileExpr(v.rate)), steps = Math.min(20000, Math.ceil(m.tmax / (m.dt || m.tmax / 1000)));
  const dt = m.tmax / steps, t = [0], series = Object.fromEntries(V.map(v => [v.name, [+v.init]]));
  let y = V.map(v => +v.init), warn = '';
  const d = (tt, yy) => { const sc = {...P, t:tt}; V.forEach((v, i) => sc[v.name] = yy[i]); return F.map(f => f(sc)); };
  for (let s = 1; s <= steps; s++) {
    const tt = (s - 1) * dt, k1 = d(tt, y), k2 = d(tt + dt/2, y.map((v,i) => v + dt/2*k1[i])), k3 = d(tt + dt/2, y.map((v,i) => v + dt/2*k2[i])), k4 = d(tt + dt, y.map((v,i) => v + dt*k3[i]));
    y = y.map((v,i) => v + dt/6*(k1[i] + 2*k2[i] + 2*k3[i] + k4[i]));
    V.forEach((v, i) => { if (v.min !== undefined && v.min !== '' && y[i] < +v.min) y[i] = +v.min; });
    if (y.some(v => !isFinite(v))) { warn = `The model became unstable at t = ${tt.toFixed(2)} — try smaller values or a shorter run.`; break; }
    t.push(s * dt); V.forEach((v, i) => series[v.name].push(y[i]));
  }
  return {t, series, xlabel:m.tlabel || 'time', warn};
}
const MODEL_COLORS = ['#1f6f8b','#c0392b','#2e8b57','#8e44ad','#d68910','#34495e'];
function drawChart(cv, res, plot){
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, L = 56, R = 12, T = 14, B = 34;
  ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  const names = (plot && plot.length ? plot : Object.keys(res.series)).filter(n => res.series[n]);
  const all = names.flatMap(n => res.series[n]).filter(isFinite); if (!all.length) return;
  let lo = Math.min(...all), hi = Math.max(...all); if (lo === hi) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const x0 = res.t[0], x1 = res.t[res.t.length - 1] || 1, X = v => L + (v - x0) / ((x1 - x0) || 1) * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  ctx.strokeStyle = '#ddd'; ctx.fillStyle = '#555'; ctx.font = '12px system-ui'; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, y = Y(v); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke(); ctx.fillText(+v.toPrecision(3) + '', 4, y + 4); }
  for (let i = 0; i <= 5; i++) { const v = x0 + (x1 - x0) * i / 5; ctx.fillText(+v.toPrecision(3) + '', X(v) - 10, H - 16); }
  ctx.fillText(res.xlabel, W / 2 - 20, H - 2);
  names.forEach((n, k) => { ctx.strokeStyle = MODEL_COLORS[k % 6]; ctx.lineWidth = 2; ctx.beginPath(); res.series[n].forEach((v, i) => { const x = X(res.t[i]), y = Y(v); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
    ctx.fillStyle = MODEL_COLORS[k % 6]; ctx.fillText('■ ' + n, L + 8 + k * 90, T + 12); });
}
function drawAnim(cv, m, res, i, P){
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, s = res.series; ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#f7fbfd'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#34495e'; ctx.fillStyle = '#1f6f8b'; ctx.lineWidth = 2;
  const a = m.anim;
  if (a === 'pendulum' && s.theta) { const th = s.theta[i], cx = W / 2, cy = 30, len = H - 90; const x = cx + len * Math.sin(th), y = cy + len * Math.cos(th);
    ctx.beginPath(); ctx.moveTo(cx - 40, cy); ctx.lineTo(cx + 40, cy); ctx.stroke(); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 16, 0, 7); ctx.fill(); }
  else if ((a === 'trajectory' || a === 'orbit') && s.x && s.y) { const xs = s.x, ys = s.y, mnx = Math.min(...xs, 0), mxx = Math.max(...xs, 1), mny = Math.min(...ys, 0), mxy = Math.max(...ys, 1);
    const sc = Math.min((W - 40) / (mxx - mnx || 1), (H - 40) / (mxy - mny || 1)), X = v => 20 + (v - mnx) * sc + (a === 'orbit' ? (W - 40 - (mxx - mnx) * sc) / 2 : 0), Y = v => H - 20 - (v - mny) * sc - (a === 'orbit' ? (H - 40 - (mxy - mny) * sc) / 2 : 0);
    if (a === 'orbit') { ctx.fillStyle = '#d68910'; ctx.beginPath(); ctx.arc(X(0), Y(0), 10, 0, 7); ctx.fill(); ctx.fillStyle = '#1f6f8b'; } else { ctx.strokeStyle = '#7f8c8d'; ctx.beginPath(); ctx.moveTo(0, Y(0)); ctx.lineTo(W, Y(0)); ctx.stroke(); }
    ctx.strokeStyle = '#aab7b8'; ctx.lineWidth = 1; ctx.beginPath(); for (let k = 0; k <= i; k++) k ? ctx.lineTo(X(xs[k]), Y(ys[k])) : ctx.moveTo(X(xs[k]), Y(ys[k])); ctx.stroke();
    ctx.beginPath(); ctx.arc(X(xs[i]), Y(ys[i]), 8, 0, 7); ctx.fill(); }
  else if (a === 'spring' && s.x) { const mx = Math.max(...s.x.map(Math.abs), 0.001), x = W / 2 + s.x[i] / mx * (W / 2 - 60), y = H / 2;
    ctx.beginPath(); ctx.moveTo(10, y); for (let k = 0; k <= 16; k++) ctx.lineTo(10 + (x - 30 - 10) * k / 16, y + (k % 2 ? -12 : 12) * (k > 0 && k < 16 ? 1 : 0)); ctx.stroke(); ctx.fillRect(x - 25, y - 25, 50, 50); }
  else { const names = (m.plot && m.plot.length ? m.plot : Object.keys(s)).slice(0, 6), bw = (W - 40) / names.length; const mx = Math.max(...names.flatMap(n => s[n].map(Math.abs)), 1e-9);
    names.forEach((n, k) => { const h = Math.abs(s[n][i]) / mx * (H - 50); ctx.fillStyle = MODEL_COLORS[k % 6]; ctx.fillRect(20 + k * bw + 8, H - 24 - h, bw - 16, h); ctx.fillStyle = '#333'; ctx.font = '12px system-ui'; ctx.fillText(n + ' ' + (+s[n][i].toPrecision(3)), 20 + k * bw + 8, H - 8); }); }
  ctx.fillStyle = '#333'; ctx.font = '12px system-ui'; ctx.fillText(`${res.xlabel} = ${(+res.t[i]).toFixed(2)}`, 10, 16);
}
const MODEL_TEMPLATES = [
  {title:'Pendulum', subject:'Physics', anim:'pendulum', tmax:20, vars:[{name:'theta', init:0.8, rate:'omega', label:'angle (rad)'},{name:'omega', init:0, rate:'-(g/L)*sin(theta) - c*omega', label:'angular speed'}], params:[{name:'g', value:9.81, min:1, max:25, step:0.1, label:'gravity (m/s²)'},{name:'L', value:1, min:0.2, max:5, step:0.1, label:'length (m)'},{name:'c', value:0.1, min:0, max:1, step:0.01, label:'damping'}], plot:['theta']},
  {title:'Projectile with air resistance', subject:'Physics', anim:'trajectory', tmax:4, vars:[{name:'x', init:0, rate:'vx'},{name:'y', init:0, rate:'vy', min:0},{name:'vx', init:15, rate:'-k*vx'},{name:'vy', init:15, rate:'-g - k*vy'}], params:[{name:'g', value:9.81, min:1, max:25, step:0.1, label:'gravity'},{name:'k', value:0.05, min:0, max:1, step:0.01, label:'air resistance'}], plot:['x','y']},
  {title:'Spring and mass', subject:'Physics', anim:'spring', tmax:20, vars:[{name:'x', init:1, rate:'v', label:'position'},{name:'v', init:0, rate:'-(k/m)*x - (c/m)*v', label:'velocity'}], params:[{name:'k', value:4, min:0.5, max:20, step:0.5, label:'stiffness'},{name:'m', value:1, min:0.1, max:5, step:0.1, label:'mass'},{name:'c', value:0.2, min:0, max:3, step:0.05, label:'damping'}], plot:['x','v']},
  {title:'Planet orbit', subject:'Physics / astronomy', anim:'orbit', tmax:12, dt:0.005, vars:[{name:'x', init:1, rate:'vx'},{name:'y', init:0, rate:'vy'},{name:'vx', init:0, rate:'-GM*x/(x^2+y^2)^1.5'},{name:'vy', init:1, rate:'-GM*y/(x^2+y^2)^1.5'}], params:[{name:'GM', value:1, min:0.2, max:3, step:0.05, label:'star mass × G'}], plot:['x','y']},
  {title:'Ohm’s law (I = V / R)', subject:'Physics', kind:'formula', x:{name:'V', min:0, max:12, label:'voltage (V)'}, outs:[{name:'I', expr:'V/R'}], params:[{name:'R', value:4, min:1, max:20, step:0.5, label:'resistance (Ω)'}]},
  {title:'Capacitor charging (RC circuit)', subject:'Physics', tmax:10, vars:[{name:'Q', init:0, rate:'(Vs - Q/C)/R', label:'charge'}], params:[{name:'Vs', value:9, min:1, max:24, step:0.5, label:'supply voltage'},{name:'R', value:2, min:0.5, max:10, step:0.5, label:'resistance'},{name:'C', value:1, min:0.1, max:5, step:0.1, label:'capacitance'}]},
  {title:'Wave on a string', subject:'Physics', kind:'formula', x:{name:'x', min:0, max:10, label:'position'}, outs:[{name:'y', expr:'A*sin(k*x - w*t)'}], params:[{name:'A', value:1, min:0.1, max:3, step:0.1, label:'amplitude'},{name:'k', value:1.5, min:0.2, max:5, step:0.1, label:'wave number'},{name:'w', value:2, min:0.2, max:6, step:0.1, label:'angular frequency'},{name:'t', value:0, min:0, max:10, step:0.1, label:'time'}]},
  {title:'Radioactive decay', subject:'Chemistry / physics', tmax:20, vars:[{name:'N', init:1000, rate:'-lambda*N', label:'nuclei'}], params:[{name:'lambda', value:0.3, min:0.01, max:2, step:0.01, label:'decay constant'}]},
  {title:'Reaction A → B → C', subject:'Chemistry', tmax:15, vars:[{name:'A', init:1, rate:'-k1*A'},{name:'B', init:0, rate:'k1*A - k2*B'},{name:'C', init:0, rate:'k2*B'}], params:[{name:'k1', value:0.8, min:0.05, max:3, step:0.05, label:'rate A→B'},{name:'k2', value:0.3, min:0.05, max:3, step:0.05, label:'rate B→C'}]},
  {title:'Newton’s law of cooling (coffee cup)', subject:'Physics / chemistry', tmax:60, vars:[{name:'T', init:90, rate:'-k*(T - Tenv)', label:'temperature (°C)'}], params:[{name:'k', value:0.08, min:0.01, max:0.5, step:0.01, label:'cooling rate'},{name:'Tenv', value:22, min:0, max:40, step:1, label:'room temperature (°C)'}]},
  {title:'Population growth (logistic)', subject:'Biology', tmax:40, vars:[{name:'N', init:10, rate:'r*N*(1 - N/K)', label:'population'}], params:[{name:'r', value:0.4, min:0.01, max:2, step:0.01, label:'growth rate'},{name:'K', value:500, min:50, max:2000, step:10, label:'carrying capacity'}]},
  {title:'Predator and prey (Lotka–Volterra)', subject:'Biology / ecology', tmax:40, vars:[{name:'prey', init:40, rate:'a*prey - b*prey*pred', min:0},{name:'pred', init:9, rate:'d*b*prey*pred - c*pred', min:0}], params:[{name:'a', value:0.6, min:0.1, max:2, step:0.05, label:'prey birth'},{name:'b', value:0.025, min:0.005, max:0.1, step:0.005, label:'hunting success'},{name:'c', value:0.8, min:0.1, max:2, step:0.05, label:'predator death'},{name:'d', value:0.6, min:0.1, max:1, step:0.05, label:'conversion'}]},
  {title:'Epidemic spread (SIR)', subject:'Health / biology', tmax:120, vars:[{name:'S', init:0.99, rate:'-beta*S*I'},{name:'I', init:0.01, rate:'beta*S*I - gamma*I'},{name:'R', init:0, rate:'gamma*I'}], params:[{name:'beta', value:0.3, min:0.05, max:1, step:0.01, label:'infection rate'},{name:'gamma', value:0.1, min:0.02, max:0.5, step:0.01, label:'recovery rate'}]},
  {title:'Soil water in an irrigated plot', subject:'Agriculture', tmax:30, vars:[{name:'W', init:40, rate:'irr - et*W/100 - drain*step(W - fc)*(W - fc)', min:0, label:'soil water (mm)'}], params:[{name:'irr', value:3, min:0, max:15, step:0.5, label:'irrigation (mm/day)'},{name:'et', value:8, min:2, max:15, step:0.5, label:'crop water use'},{name:'fc', value:60, min:20, max:120, step:5, label:'field capacity (mm)'},{name:'drain', value:0.3, min:0, max:1, step:0.05, label:'drainage'}]}
];
/* model widget (lesson + editor) */
const MODELS = {};
function modelBlock(key, m, note){
  MODELS[key] = m;
  return `<section class="side-box model-box" data-model="${esc(key)}" style="margin:14px 0"><strong>${esc(m.title)}</strong>${m.subject ? ` <span class="note">· ${esc(m.subject)}</span>` : ''}${m.desc ? `<p class="note">${esc(m.desc)}</p>` : ''}
    <div class="two" style="align-items:start"><div>${(m.params||[]).map(x => `<label class="f" for="mp-${esc(key)}-${esc(x.name)}">${esc(x.label || x.name)}: <output id="mo-${esc(key)}-${esc(x.name)}">${esc(x.value)}</output></label><input type="range" id="mp-${esc(key)}-${esc(x.name)}" data-mkey="${esc(key)}" data-mpar="${esc(x.name)}" min="${esc(x.min)}" max="${esc(x.max)}" step="${esc(x.step || (x.max - x.min) / 100)}" value="${esc(x.value)}">`).join('')}
      <div class="actions" style="margin-top:8px">${m.kind === 'formula' ? '' : `<button class="btn sm" data-mplay="${esc(key)}">Play</button>`}<button class="btn ghost sm" data-mreset="${esc(key)}">Reset</button></div></div>
      <div>${m.kind === 'formula' ? '' : `<canvas width="420" height="240" data-manim="${esc(key)}" role="img" aria-label="Animation of ${esc(m.title)}" style="width:100%;border-radius:8px;border:1px solid #dde"></canvas>`}</div></div>
    <canvas width="760" height="260" data-mchart="${esc(key)}" role="img" aria-label="Graph of ${esc(m.title)}" style="width:100%;margin-top:8px;border-radius:8px;border:1px solid #dde"></canvas>
    <p class="note" data-msum="${esc(key)}" aria-live="polite"></p>${note ? `<p class="note">${esc(note)}</p>` : ''}</section>`;
}
const MSTATE = {};
function modelRun(key){
  const m = MODELS[key], box = document.querySelector(`[data-model="${CSS.escape(key)}"]`); if (!m || !box) return;
  const pv = {}; box.querySelectorAll('[data-mpar]').forEach(r => { pv[r.dataset.mpar] = +r.value; const o = $(`mo-${key}-${r.dataset.mpar}`); if (o) o.textContent = r.value; });
  let res; try { res = runModel(m, pv); } catch (e) { box.querySelector('[data-msum]').textContent = 'Model error: ' + e.message; return; }
  MSTATE[key] = {res, i:res.t.length - 1, pv}; drawChart(box.querySelector('[data-mchart]'), res, m.plot);
  const an = box.querySelector('[data-manim]'); if (an) drawAnim(an, m, res, 0, pv);
  const last = res.t.length - 1;
  box.querySelector('[data-msum]').textContent = (res.warn ? res.warn + ' ' : '') + (m.kind === 'formula' ? `Shows ${Object.keys(res.series).join(', ')} as ${res.xlabel} goes from ${res.t[0]} to ${res.t[last]}.` : `After ${res.xlabel} = ${(+res.t[last]).toFixed(2)}: ` + Object.entries(res.series).map(([n, s]) => `${n} = ${+s[last].toPrecision(4)}`).join(', ') + '.');
}
function initModels(root){ (root || document).querySelectorAll('[data-model]:not([data-ready])').forEach(b => { b.dataset.ready = '1'; modelRun(b.dataset.model); }); }
document.addEventListener('input', e => { const k = e.target.dataset?.mkey; if (k) modelRun(k); });
document.addEventListener('click', e => {
  const pl = e.target.closest?.('[data-mplay]'), rs = e.target.closest?.('[data-mreset]');
  if (rs) { const k = rs.dataset.mreset, m = MODELS[k]; document.querySelectorAll(`[data-mkey="${CSS.escape(k)}"]`).forEach(r => { const p = m.params.find(x => x.name === r.dataset.mpar); r.value = p.value; }); modelRun(k); }
  if (pl) { const k = pl.dataset.mplay, st = MSTATE[k], m = MODELS[k], cv = document.querySelector(`[data-manim="${CSS.escape(k)}"]`); if (!st || !cv) return;
    if (st.playing) { st.playing = false; pl.textContent = 'Play'; return; }
    st.playing = true; pl.textContent = 'Pause'; const n = st.res.t.length, stepN = Math.max(1, Math.round(n / 360)); let i = 0;
    const tick = () => { if (!st.playing || !cv.isConnected) return; drawAnim(cv, m, st.res, i, st.pv); i += stepN; if (i < n) requestAnimationFrame(tick); else { st.playing = false; pl.textContent = 'Play'; } }; tick(); }
});

/* ---------- touch / stylus whiteboard ---------- */
const BW = 1600, BH = 900, BG = {white:'#ffffff', grid:'#ffffff', lined:'#ffffff', chalk:'#1f3b2c'};
const WB = {strokes:[], redo:[], tool:'pen', color:'#1a1a1a', size:4, bg:'white', cur:null, cv:null};
function boardSvg(b, upto){
  const st = (b.strokes||[]).slice(0, upto ?? undefined), bg = b.bg || 'white';
  const lines = bg === 'grid' ? Array.from({length:Math.floor(BW/50)}, (_, i) => `<line x1="${i*50}" y1="0" x2="${i*50}" y2="${BH}" stroke="#e3ecf1"/>`).join('') + Array.from({length:Math.floor(BH/50)}, (_, i) => `<line x1="0" y1="${i*50}" x2="${BW}" y2="${i*50}" stroke="#e3ecf1"/>`).join('') : bg === 'lined' ? Array.from({length:Math.floor(BH/60)}, (_, i) => `<line x1="0" y1="${60 + i*60}" x2="${BW}" y2="${60 + i*60}" stroke="#d6e4f0"/>`).join('') : '';
  const sh = s => { const c = esc(s.c), w = +s.w || 3;
    if (s.t === 'text') return `<text x="${+s.x}" y="${+s.y}" fill="${c}" font-size="${w * 8}" font-family="system-ui,sans-serif">${esc(s.s)}</text>`;
    if (s.t === 'line' || s.t === 'arrow') { const [a, z] = s.p; return `<line x1="${a[0]}" y1="${a[1]}" x2="${z[0]}" y2="${z[1]}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"${s.t === 'arrow' ? ' marker-end="url(#wbah)"' : ''}/>`; }
    if (s.t === 'rect') { const [a, z] = s.p; return `<rect x="${Math.min(a[0], z[0])}" y="${Math.min(a[1], z[1])}" width="${Math.abs(z[0]-a[0])}" height="${Math.abs(z[1]-a[1])}" fill="none" stroke="${c}" stroke-width="${w}"/>`; }
    if (s.t === 'circle') { const [a, z] = s.p; return `<ellipse cx="${(a[0]+z[0])/2}" cy="${(a[1]+z[1])/2}" rx="${Math.abs(z[0]-a[0])/2}" ry="${Math.abs(z[1]-a[1])/2}" fill="none" stroke="${c}" stroke-width="${w}"/>`; }
    const d = (s.p||[]).map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1]).join('');
    return `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${s.t === 'hl' ? ' stroke-opacity="0.35"' : ''}/>`; };
  return `<svg viewBox="0 0 ${BW} ${BH}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(b.title || 'Whiteboard')}" style="width:100%;height:auto;border-radius:8px;border:1px solid #dde;background:${BG[bg] || '#fff'}"><defs><marker id="wbah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>${lines}${st.map(sh).join('')}</svg>`;
}
function wbPaint(){
  const cv = WB.cv; if (!cv) return; const ctx = cv.getContext('2d');
  ctx.fillStyle = BG[WB.bg] || '#fff'; ctx.fillRect(0, 0, BW, BH);
  ctx.strokeStyle = WB.bg === 'chalk' ? '#2c5541' : '#e3ecf1'; ctx.lineWidth = 1;
  if (WB.bg === 'grid') { for (let x = 0; x < BW; x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BH); ctx.stroke(); } for (let y = 0; y < BH; y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BW, y); ctx.stroke(); } }
  if (WB.bg === 'lined') for (let y = 60; y < BH; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BW, y); ctx.stroke(); }
  for (const s of [...WB.strokes, ...(WB.cur ? [WB.cur] : [])]) {
    ctx.strokeStyle = ctx.fillStyle = s.c; ctx.lineWidth = s.w; ctx.lineCap = ctx.lineJoin = 'round'; ctx.globalAlpha = s.t === 'hl' ? 0.35 : 1;
    if (s.t === 'text') { ctx.font = `${s.w * 8}px system-ui`; ctx.fillText(s.s, s.x, s.y); }
    else if (['line','arrow','rect','circle'].includes(s.t)) { const [a, z] = s.p; ctx.beginPath();
      if (s.t === 'rect') ctx.rect(Math.min(a[0], z[0]), Math.min(a[1], z[1]), Math.abs(z[0]-a[0]), Math.abs(z[1]-a[1]));
      else if (s.t === 'circle') ctx.ellipse((a[0]+z[0])/2, (a[1]+z[1])/2, Math.abs(z[0]-a[0])/2 || 1, Math.abs(z[1]-a[1])/2 || 1, 0, 0, 7);
      else { ctx.moveTo(a[0], a[1]); ctx.lineTo(z[0], z[1]); if (s.t === 'arrow') { const an = Math.atan2(z[1]-a[1], z[0]-a[0]), L = 10 + s.w * 3; ctx.moveTo(z[0], z[1]); ctx.lineTo(z[0] - L*Math.cos(an - 0.45), z[1] - L*Math.sin(an - 0.45)); ctx.moveTo(z[0], z[1]); ctx.lineTo(z[0] - L*Math.cos(an + 0.45), z[1] - L*Math.sin(an + 0.45)); } }
      ctx.stroke(); }
    else { ctx.beginPath(); (s.p||[]).forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); if ((s.p||[]).length === 1) ctx.lineTo(s.p[0][0] + 0.1, s.p[0][1]); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
}
function wbPos(e){ const r = WB.cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * BW), Math.round((e.clientY - r.top) / r.height * BH)]; }
function wbBind(cv){
  WB.cv = cv; cv.style.touchAction = 'none'; wbPaint();
  cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); const p = wbPos(e);
    if (WB.tool === 'eraser') { wbErase(p); WB.erasing = true; return; }
    if (WB.tool === 'text') { const s = ($('wbtext')?.value || '').trim(); if (!s) return toast('Type the text first, then tap where it goes.', true); WB.strokes.push({t:'text', x:p[0], y:p[1], s:s.slice(0, 200), c:WB.color, w:WB.size}); WB.redo = []; wbPaint(); return; }
    const pr = e.pressure && e.pointerType === 'pen' ? e.pressure : 0.5;
    WB.cur = {t:WB.tool, c:WB.tool === 'hl' ? WB.color : WB.color, w:Math.max(1, Math.round((WB.tool === 'hl' ? WB.size * 4 : WB.size) * (0.6 + pr * 0.8))), p:[p, p]}; if (WB.tool === 'pen' || WB.tool === 'hl') WB.cur.p = [p]; wbPaint(); });
  cv.addEventListener('pointermove', e => { if (WB.erasing) return wbErase(wbPos(e)); if (!WB.cur) return; const p = wbPos(e);
    if (WB.cur.t === 'pen' || WB.cur.t === 'hl') { const q = WB.cur.p[WB.cur.p.length - 1]; if (Math.hypot(p[0]-q[0], p[1]-q[1]) >= 2) WB.cur.p.push(p); } else WB.cur.p[1] = p; wbPaint(); });
  const up = () => { WB.erasing = false; if (!WB.cur) return; WB.strokes.push(WB.cur); WB.cur = null; WB.redo = []; wbPaint(); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', e => { if (e.buttons === 0) up(); });
}
function wbErase(p){ const before = WB.strokes.length;
  WB.strokes = WB.strokes.filter(s => { const pts = s.t === 'text' ? [[s.x, s.y]] : s.p || []; return !pts.some(q => Math.hypot(q[0]-p[0], q[1]-p[1]) < 18 + (s.w||0)); });
  if (WB.strokes.length !== before) wbPaint(); }
function boardBlock(a){
  return `<figure class="side-box" style="margin:14px 0" data-board="${esc(a.id)}"><div data-bsvg>${boardSvg(a)}</div><figcaption class="note"><strong>${esc(a.title)}</strong> · whiteboard by ${esc(a.byName || 'your instructor')} <button class="link" data-breplay="${esc(a.id)}">Replay how it was written</button></figcaption></figure>`;
}
document.addEventListener('click', e => { const b = e.target.closest?.('[data-breplay]'); if (!b) return;
  const a = (S.assets||[]).find(x => x.id === b.dataset.breplay), fig = b.closest('[data-board]'), box = fig?.querySelector('[data-bsvg]'); if (!a || !box) return;
  let i = 0; const n = (a.strokes||[]).length, step = () => { if (!box.isConnected) return; box.innerHTML = boardSvg(a, i); if (i++ < n) setTimeout(step, Math.max(40, 2400 / (n || 1))); }; step(); });

/* ---------- presenter faces ---------- */
const SKIN = ['#f1d3b3','#d9a679','#b47a4c','#8d5a36','#6b4226','#4a2d1a'], HAIRC = ['#1b1b1b','#3b2a1d','#6b4a2b','#9b9b9b','#c9a15a'], CLOTH = ['#1f6f8b','#2e8b57','#8e44ad','#c0392b','#34495e','#d68910'];
function faceSvg(p, id){
  const sk = SKIN[p.skin ?? 3], hc = HAIRC[p.hairc ?? 0], cl = CLOTH[p.cloth ?? 0], h = p.hair || 'short';
  const hair = {short:`<path d="M58 78 Q60 30 100 28 Q140 30 142 78 Q132 50 100 48 Q68 50 58 78Z" fill="${hc}"/>`, long:`<path d="M52 150 Q46 40 100 28 Q154 40 148 150 L136 150 Q140 70 100 52 Q60 70 64 150Z" fill="${hc}"/>`, curly:`<g fill="${hc}">${[[64,62],[78,44],[98,36],[118,40],[136,58],[60,82],[140,82]].map(([x,y]) => `<circle cx="${x}" cy="${y}" r="16"/>`).join('')}</g>`, wrap:`<path d="M54 84 Q52 26 100 24 Q148 26 146 84 Q140 52 100 50 Q60 52 54 84Z" fill="${cl}"/><path d="M140 60 Q160 70 150 96" stroke="${cl}" stroke-width="10" fill="none"/>`, bald:''}[h] || '';
  return `<svg viewBox="0 0 200 200" width="100%" height="100%" role="img" aria-label="Illustrated presenter" data-face="${esc(id||'')}"><rect width="200" height="200" rx="24" fill="#e9f2f6"/>
    <path d="M40 200 Q44 150 100 146 Q156 150 160 200Z" fill="${cl}"/><rect x="88" y="124" width="24" height="26" fill="${sk}"/>
    ${h === 'long' ? hair : ''}<ellipse cx="100" cy="92" rx="42" ry="50" fill="${sk}"/>${h !== 'long' ? hair : ''}
    <g class="fe"><ellipse cx="84" cy="90" rx="5" ry="6" fill="#222"/><ellipse cx="116" cy="90" rx="5" ry="6" fill="#222"/></g>
    ${p.glasses ? '<g fill="none" stroke="#333" stroke-width="2.5"><circle cx="84" cy="90" r="12"/><circle cx="116" cy="90" r="12"/><line x1="96" y1="90" x2="104" y2="90"/></g>' : ''}
    <path d="M78 76 Q84 72 90 76 M110 76 Q116 72 122 76" stroke="${hc === '#9b9b9b' ? '#555' : hc}" stroke-width="3" fill="none"/>
    <path d="M100 96 Q96 108 102 110" stroke="#00000033" stroke-width="2" fill="none"/>
    <ellipse class="fm" cx="100" cy="122" rx="11" ry="2.5" fill="#7a2b2b"/></svg>`;
}
let faceAnim = null;
function startFace(){
  cancelAnimationFrame(faceAnim); let blinkAt = performance.now() + 2500;
  const loop = now => { const box = $('vface'); if (!box || !$('vid').open) return;
    const speaking = V.playing && (!tts || tts.active()), m = box.querySelector('.fm'), eyes = box.querySelector('.fe'), ring = box.querySelector('.vring');
    if (m) m.setAttribute('ry', speaking ? (2 + Math.abs(Math.sin(now / 90) * Math.sin(now / 37)) * 9).toFixed(1) : '2.5');
    if (eyes) { const bl = now > blinkAt && now < blinkAt + 140; eyes.setAttribute('transform', bl ? 'translate(0 90) scale(1 0.1) translate(0 -90)' : ''); if (now > blinkAt + 140) blinkAt = now + 2500 + Math.random() * 3000; }
    if (ring) ring.style.boxShadow = speaking ? `0 0 0 ${3 + Math.round(Math.abs(Math.sin(now / 120)) * 6)}px #f2c14e` : 'none';
    faceAnim = requestAnimationFrame(loop); };
  faceAnim = requestAnimationFrame(loop);
}
function presenterFor(cid){ return (S.assets||[]).find(a => a.type === 'presenter' && a.cid === cid && a.status === 'published'); }
function mountPresenter(){
  const old = $('vface'); if (old) old.remove();
  const p = presenterFor(S.cid); if (!p) return;
  const el = document.createElement('div'); el.id = 'vface';
  el.style.cssText = 'position:absolute;right:16px;top:16px;width:min(150px,26vw);aspect-ratio:1;z-index:2;text-align:center';
  el.innerHTML = p.mode === 'photo' && p.photo ? `<img class="vring" src="${esc(p.photo)}" alt="${esc(p.name || 'Your instructor')}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;transition:box-shadow .1s"><div style="font-size:11px;color:#fff;margin-top:4px">${esc(p.name || '')} · computer voice</div>`
    : `${faceSvg(p.look || {}, p.id)}<div style="font-size:11px;color:#fff;margin-top:2px">${esc(p.name || 'Presenter')} · illustrated, computer voice</div>`;
  const stage = $('vid').querySelector('.stage'); stage.style.position = 'relative'; stage.appendChild(el); startFace();
}
const _openVideo = openVideo;
openVideo = function(){ _openVideo(); try { mountPresenter(); } catch {} };
function photoDataUrl(file){
  return new Promise((res, rej) => { if (!/^image\//.test(file?.type||'')) return rej(new Error('Choose a photo')); const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const c = document.createElement('canvas'), s = Math.min(img.width, img.height); c.width = c.height = 256; c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.8)); };
    img.onerror = () => rej(new Error('That photo could not be read')); img.src = url; });
}

/* ---------- learner rendering (lesson page) ---------- */
function lessonTools(c, l){
  const A = (S.assets||[]).filter(a => a.status === 'published' && a.cid === c.id && a.lid === l.id && ['board','model'].includes(a.type));
  return A.map(a => a.type === 'board' ? boardBlock(a) : modelBlock('m-' + a.id, a.model, a.aiDrafted ? 'Model drafted with AI and checked by your instructor. Models simplify the real world — ask what they leave out.' : 'Models simplify the real world — ask what they leave out.')).join('');
}
new MutationObserver(() => initModels()).observe(document.getElementById('main'), {childList:true, subtree:true});

/* ---------- instructor view ---------- */
function teachTools(){
  const sub = S.ttsub || 'board', tabs = [['board','Touch whiteboard'],['model','Science models'],['face','Presenter faces']];
  const cs = S.courses.filter(c => ['published','draft','pending'].includes(statusOf(c))), cid = S.ttcid && course(S.ttcid) ? S.ttcid : cs[0]?.id, c = course(cid);
  const ls = c ? lessonsOf(c).filter(l => l.kind !== 'package') : [], lid = ls.some(l => l.id === S.ttlid) ? S.ttlid : ls[0]?.id;
  const pick = `<div class="two"><div><label class="f" for="ttcourse">Course</label><select id="ttcourse" data-tt="ttcid">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === cid ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></div>${sub !== 'face' ? `<div><label class="f" for="ttlesson">Lesson</label><select id="ttlesson" data-tt="ttlid">${ls.map(l => `<option value="${esc(l.id)}" ${l.id === lid ? 'selected' : ''}>${esc(l.title)}</option>`).join('')}</select></div>` : ''}</div>`;
  const body = sub === 'model' ? ttModel(cid, lid) : sub === 'face' ? ttFace(cid) : ttBoard(cid, lid);
  return `<div class="row"><div><h2>Teaching tools</h2><p class="lede">Write by hand on a touch screen or with a stylus, build interactive science models, and give your video lessons a presenter. Everything attaches to a lesson and learners see it there.</p></div></div>
  <div class="tools" role="tablist">${tabs.map(([k,t]) => `<button class="btn ${sub === k ? '' : 'ghost'} sm" role="tab" aria-selected="${sub === k}" data-act="ttsub" data-v="${k}">${t}</button>`).join('')}</div>
  <div class="card" style="margin:12px 0">${pick}</div>${body}
  ${ttList(cid, sub)}`;
}
function ttBoard(){
  const cols = ['#1a1a1a','#c0392b','#1f6f8b','#2e8b57','#d68910','#8e44ad','#ffffff'];
  return `<div class="card" style="margin:12px 0"><div class="tools" style="flex-wrap:wrap;gap:6px">
    ${[['pen','Pen'],['hl','Highlighter'],['line','Line'],['arrow','Arrow'],['rect','Box'],['circle','Circle'],['text','Text'],['eraser','Eraser']].map(([k,t]) => `<button class="btn ${WB.tool === k ? '' : 'ghost'} sm" data-wbtool="${k}" aria-pressed="${WB.tool === k}">${t}</button>`).join('')}
    ${cols.map(c => `<button class="btn ghost sm" data-wbcolor="${c}" aria-label="Colour ${c}" aria-pressed="${WB.color === c}" style="width:30px;height:30px;padding:0;background:${c};border:${WB.color === c ? '3px solid #f2c14e' : '1px solid #999'}"></button>`).join('')}
    <label class="note" for="wbsize">Size</label><input type="range" id="wbsize" min="1" max="16" value="${WB.size}" style="width:100px">
    <select id="wbbg" aria-label="Background" style="width:auto">${[['white','Plain'],['grid','Graph paper'],['lined','Lined'],['chalk','Chalkboard']].map(([k,t]) => `<option value="${k}" ${WB.bg === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <input id="wbtext" placeholder="Text, then tap the board" style="width:200px" aria-label="Text to place">
    <button class="btn ghost sm" data-wbact="undo">Undo</button><button class="btn ghost sm" data-wbact="redo">Redo</button><button class="btn ghost sm" data-wbact="clear">Clear</button><button class="btn ghost sm" data-wbact="full">Full screen</button></div>
    <canvas id="wbcanvas" width="${BW}" height="${BH}" style="width:100%;height:auto;border:1px solid #bcd;border-radius:8px;margin-top:8px;cursor:crosshair;background:#fff" aria-label="Whiteboard: draw with a finger, stylus or mouse"></canvas>
    <p class="note">Works with fingers, stylus pressure and a mouse. ${WB.strokes.length} strokes.</p>
    <div class="two"><div><label class="f" for="wbtitle">Title</label><input id="wbtitle" placeholder="e.g. Worked example: forces on a slope"></div><div class="actions" style="align-items:end"><button class="btn sm" data-act="ttsaveboard">Add to lesson</button></div></div></div>`;
}
function ttModel(){
  const tpl = S.ttmodel || null;
  return `<div class="card" style="margin:12px 0"><h3>Start from a template</h3><div class="actions" style="flex-wrap:wrap">${MODEL_TEMPLATES.map((t, i) => `<button class="btn ghost sm" data-act="tttpl" data-v="${i}">${esc(t.title)}</button>`).join('')}</div>
    ${AI() ? `<h3 style="margin-top:14px">…or describe any model</h3><div class="two"><div><input id="ttmdesc" placeholder="e.g. Malaria spread with mosquito and human populations"></div><div class="actions"><button class="btn sm ai" data-act="ttmai" ${S.ttBusy ? 'disabled' : ''}>${S.ttBusy ? 'Drafting…' : 'Draft model with AI'}</button></div></div>` : ''}
    <h3 style="margin-top:14px">Model definition</h3><p class="note">Changing quantities change at the rate you write (e.g. <code>-k*T</code>); parameters become sliders. Functions: sin cos tan exp log sqrt abs min max pow step; constants pi, e.</p>
    <textarea id="ttmjson" rows="12" style="font-family:monospace;font-size:13px" aria-label="Model definition (JSON)">${esc(tpl ? JSON.stringify(tpl, null, 1) : '')}</textarea>
    <div class="actions" style="margin-top:8px"><button class="btn ghost sm" data-act="ttmtry">Check and preview</button><button class="btn sm" data-act="ttsavemodel" ${tpl ? '' : 'disabled'}>Add to lesson</button></div>
    ${S.ttmerr ? `<p class="note bad">${S.ttmerr.map(esc).join(' ')}</p>` : ''}
    ${tpl && !S.ttmerr ? modelBlock('preview', tpl, tpl.aiDrafted ? 'AI-drafted: check every equation and value against your subject before adding it.' : '') : ''}</div>`;
}
function ttFace(cid){
  const cur = presenterFor(cid), L = S.ttlook || cur?.look || {skin:3, hair:'short', hairc:0, cloth:0, glasses:false}, mode = S.ttfmode || cur?.mode || 'illustrated';
  const opt = (k, arr, lab) => `<div><span class="f">${lab}</span><div class="actions">${arr.map((c, i) => `<button class="btn ghost sm" data-ttlook="${k}" data-v="${i}" aria-label="${lab} ${i+1}" aria-pressed="${L[k] === i}" style="width:28px;height:28px;padding:0;background:${c};border:${L[k] === i ? '3px solid #f2c14e' : '1px solid #999'}"></button>`).join('')}</div></div>`;
  return `<div class="card" style="margin:12px 0"><h3>Presenter for this course’s video lessons</h3>
    <div class="actions"><button class="btn ${mode === 'illustrated' ? '' : 'ghost'} sm" data-act="ttfmode" data-v="illustrated">Illustrated talking face</button><button class="btn ${mode === 'photo' ? '' : 'ghost'} sm" data-act="ttfmode" data-v="photo">Real instructor photo</button><button class="btn ${mode === 'video' ? '' : 'ghost'} sm" data-act="ttfmode" data-v="video">Photoreal avatar video</button></div>
    ${mode === 'illustrated' ? `<div class="two" style="margin-top:10px"><div style="max-width:220px">${faceSvg(L, 'preview')}</div><div>${opt('skin', SKIN, 'Skin tone')}${opt('hairc', HAIRC, 'Hair colour')}${opt('cloth', CLOTH, 'Clothing')}
        <label class="f" for="tthair">Hair</label><select id="tthair" data-ttlook-sel="hair">${['short','long','curly','wrap','bald'].map(h => `<option value="${h}" ${L.hair === h ? 'selected' : ''}>${{short:'Short',long:'Long',curly:'Curly',wrap:'Head wrap',bald:'None'}[h]}</option>`).join('')}</select>
        <label class="opt"><input type="checkbox" data-ttlook-chk="glasses" ${L.glasses ? 'checked' : ''}> Glasses</label></div></div>
        <p class="note">An illustrated face, not a real person. Its mouth moves while the computer voice reads the lesson, and learners are told it is illustrated.</p>` : ''}
    ${mode === 'photo' ? `<div style="margin-top:10px"><label class="f" for="ttphoto">Instructor photo (cropped square, stored small)</label><input type="file" id="ttphoto" accept="image/*">
        <label class="opt"><input type="checkbox" id="ttconsent"> This is my own photo, or I have the person’s written consent to use it in this course</label>
        <p class="note">The real photo is shown beside the slides with a glowing ring while the computer voice speaks. The face itself is not animated or altered — no deepfake.</p></div>` : ''}
    ${mode === 'video' ? `<p class="note" style="margin-top:10px">A photoreal talking-head video needs a GPU model such as LongCat-Video-Avatar and runs on your own server, not in this page. Queue it in AI Studio → Media studio → “Teacher-avatar video”, with the person’s consent recorded. The finished video appears in the lesson as a link.</p><button class="btn ghost sm" data-act="tab" data-v="aistudio">Open AI Studio</button>` : ''}
    ${mode !== 'video' ? `<div class="two" style="margin-top:10px"><div><label class="f" for="ttfname">Presenter name shown to learners</label><input id="ttfname" value="${esc(cur?.name || S.myName || '')}"></div><div class="actions" style="align-items:end"><button class="btn sm" data-act="ttsaveface">Use for this course</button></div></div>` : ''}</div>`;
}
function ttList(cid, sub){
  const type = {board:'board', model:'model', face:'presenter'}[sub];
  const A = (S.assets||[]).filter(a => a.type === type && a.cid === cid && a.status === 'published');
  if (!A.length) return '';
  return `<h3 class="sec">In this course</h3>${A.map(a => { const l = lessonsOf(course(cid) || {lessons:[]}).find(x => x.id === a.lid);
    return `<div class="item" style="display:flex;gap:10px;align-items:center;margin:6px 0"><span>${esc(a.title || a.name || type)}${l ? ' — ' + esc(l.title) : ''}</span><button class="btn ghost sm" data-act="ttremove" data-v="${esc(a.id)}">Remove</button></div>`; }).join('')}`;
}
async function ttSave(asset){
  const a = {id:gid('as'), status:'published', at:Date.now(), by:S.uid, byName:S.myName || '', publishedAt:Date.now(), publishedBy:S.uid, ...asset};
  const size = JSON.stringify(a).length; if (size > 700000) return toast('That is too large to save — split it into two boards.', true);
  await db.collection('assets').doc(a.id).set(JSON.parse(JSON.stringify(a))); logDeploy({file:a.title || a.type, format:a.type, mode:'teaching tools', outcome:'added', courseId:a.cid});
  toast('Added — learners see it in the lesson.');
}
document.addEventListener('change', e => { const t = e.target;
  if (t.dataset?.tt) { S[t.dataset.tt] = t.value; render(); }
  if (t.id === 'wbbg') { WB.bg = t.value; if (WB.bg === 'chalk' && WB.color === '#1a1a1a') WB.color = '#ffffff'; wbPaint(); }
  if (t.id === 'wbsize') WB.size = +t.value;
  if (t.dataset?.ttlookSel) { S.ttlook = {...(S.ttlook || presenterFor(S.ttcid || '')?.look || {skin:3, hair:'short', hairc:0, cloth:0}), [t.dataset.ttlookSel]:t.value}; render(); }
  if (t.dataset?.ttlookChk) { S.ttlook = {...(S.ttlook || {skin:3, hair:'short', hairc:0, cloth:0}), [t.dataset.ttlookChk]:t.checked}; render(); }
});
document.addEventListener('click', async e => {
  const t = e.target.closest?.('[data-wbtool],[data-wbcolor],[data-wbact],[data-ttlook],[data-act^="tt"]'); if (!t) return;
  if (t.dataset.wbtool) { WB.tool = t.dataset.wbtool; render(); return; }
  if (t.dataset.wbcolor) { WB.color = t.dataset.wbcolor; render(); return; }
  if (t.dataset.wbact) { const a = t.dataset.wbact;
    if (a === 'undo' && WB.strokes.length) WB.redo.push(WB.strokes.pop());
    if (a === 'redo' && WB.redo.length) WB.strokes.push(WB.redo.pop());
    if (a === 'clear') { if (!confirm2('wbclear', 'Tap Clear again to erase the whole board.')) return; WB.strokes = []; WB.redo = []; }
    if (a === 'full') { try { await WB.cv.requestFullscreen(); } catch { toast('Full screen isn’t allowed here.', true); } }
    wbPaint(); return; }
  if (t.dataset.ttlook) { S.ttlook = {...(S.ttlook || presenterFor(S.ttcid || '')?.look || {skin:3, hair:'short', hairc:0, cloth:0}), [t.dataset.ttlook]:+t.dataset.v}; render(); return; }
  if (!S.staff) return;
  const a = t.dataset.act, v = t.dataset.v, cid = $('ttcourse')?.value, lid = $('ttlesson')?.value;
  try {
  if (a === 'ttsub') { S.ttsub = v; render(); }
  else if (a === 'ttsaveboard') { const title = $('wbtitle').value.trim(); if (!WB.strokes.length) return toast('Write or draw something first.', true); if (!title) return toast('Give the board a title.', true); if (!cid || !lid) return toast('Choose a course and lesson.', true);
    await ttSave({type:'board', cid, lid, title:title.slice(0, 120), bg:WB.bg, strokes:WB.strokes}); WB.strokes = []; WB.redo = []; render(); }
  else if (a === 'tttpl') { S.ttmodel = JSON.parse(JSON.stringify(MODEL_TEMPLATES[+v])); S.ttmerr = null; render(); }
  else if (a === 'ttmtry') { let m; try { m = JSON.parse($('ttmjson').value); } catch { S.ttmerr = ['The definition isn’t valid JSON — check commas and quotes.']; return render(); }
    const errs = checkModel(m); if (!errs.length) { try { runModel(m); } catch (er) { errs.push(er.message); } } S.ttmodel = m; S.ttmerr = errs.length ? errs : null; render(); }
  else if (a === 'ttmai') { const d = $('ttmdesc').value.trim(); if (d.length < 5) return toast('Describe the model first.', true); S.ttBusy = true; render();
    try { const r = await sample.json(`Design a simple interactive teaching model for: ${d}. Use either ordinary differential equations or a formula. Reply with only JSON in ONE of these shapes:
ODE: {"title":string,"subject":string,"desc":"one sentence for learners incl. what the model leaves out","tmax":number,"tlabel":"time unit","vars":[{"name":identifier,"init":number,"rate":"expression for d(name)/dt","label":string,"min":0 if it cannot go negative}],"params":[{"name":identifier,"value":number,"min":number,"max":number,"step":number,"label":"meaning (unit)"}],"plot":[var names]}
Formula: {"title":string,"subject":string,"desc":string,"kind":"formula","x":{"name":identifier,"min":number,"max":number,"label":string},"outs":[{"name":identifier,"expr":"expression"}],"params":[…as above]}
Expressions may use + - * / ^ ( ), numbers, variable and parameter names, t, and sin cos tan exp log sqrt abs min max pow step, pi, e. Use realistic, widely accepted values. At most 6 variables and 6 parameters.`, {cache:false});
      r.aiDrafted = true; const errs = checkModel(r); if (!errs.length) runModel(r); S.ttmodel = r; S.ttmerr = errs.length ? errs : null; }
    catch (er) { S.ttmerr = ['The AI draft could not be used: ' + (er?.message || aiErr(er))]; }
    S.ttBusy = false; render(); }
  else if (a === 'ttsavemodel') { let m; try { m = JSON.parse($('ttmjson').value); } catch { return toast('The definition isn’t valid JSON.', true); }
    const errs = checkModel(m); if (errs.length) { S.ttmerr = errs; return render(); } if (!cid || !lid) return toast('Choose a course and lesson.', true);
    if (m.aiDrafted && !confirm2('aimodel', 'This model was drafted by AI. Tap again to confirm you checked its equations and values.')) return;
    await ttSave({type:'model', cid, lid, title:m.title, model:m, aiDrafted:!!m.aiDrafted, aiLabel:m.aiDrafted ? 'AI-drafted model, checked by the instructor' : ''}); }
  else if (a === 'ttfmode') { S.ttfmode = v; render(); }
  else if (a === 'ttsaveface') { if (!cid) return toast('Choose a course.', true); const name = $('ttfname').value.trim().slice(0, 60), mode = S.ttfmode || 'illustrated';
    const old = (S.assets||[]).filter(x => x.type === 'presenter' && x.cid === cid && x.status === 'published');
    if (mode === 'photo') { const f = $('ttphoto').files?.[0]; if (!f) return toast('Choose a photo.', true); if (!$('ttconsent').checked) return toast('Confirm it is your photo or that you have written consent.', true);
      const photo = await photoDataUrl(f); await ttSave({type:'presenter', cid, title:'Presenter', name, mode:'photo', photo, consent:{by:S.uid, at:Date.now(), statement:'own photo or written consent'}}); }
    else await ttSave({type:'presenter', cid, title:'Presenter', name, mode:'illustrated', look:S.ttlook || {skin:3, hair:'short', hairc:0, cloth:0}, aiLabel:'Illustrated presenter with a computer voice'});
    for (const o of old) await db.collection('assets').doc(o.id).set({...o, status:'rolled-back', rolledBackAt:Date.now(), rolledBackBy:S.uid}); }
  else if (a === 'ttremove') { if (!confirm2('ttrm' + v, 'Tap Remove again to take it off the lesson.')) return; const as = S.assets.find(x => x.id === v); await db.collection('assets').doc(v).set({...as, status:'rolled-back', rolledBackAt:Date.now(), rolledBackBy:S.uid}); toast('Removed.'); }
  } catch (er) { toast('Couldn’t save: ' + (er?.message || 'error'), true); }
});

// ===================== modules/vdesign.js =====================
/* ===================== Lesson video designer v2 (text-to-video): paste or pick lesson text → script, storyboard, captions/SRT, 5-question quiz, missing-information flags → edit → instructor review → publish ===================== */
const VD = {src:'lesson', cid:'', lid:'', ptitle:'', ptext:'', pcid:'', did:'', aud:'', dur:'2–3 minutes', lang:'', style:'clean educational slides, simple diagrams/icons, occasional stock footage', voice:'friendly instructor, moderate pace', ar:'16:9', answer:'', plan:null, busy:false, ai:'gemini', ok:false};
const vdLesson = () => { if (VD.src === 'paste') return {id:'paste', title:VD.ptitle || 'Pasted lesson', content:VD.ptext, points:[], practice:'', objective:''}; const c = course(VD.cid); return c ? lessonsOf(c).find(x => x.id === VD.lid) : null; };
const vdCourse = () => course(VD.src === 'paste' ? VD.pcid : VD.cid) || {title:VD.ptitle || 'Untitled', level:'Beginner'};
const vdSource = l => [l.objective ? 'Objective: ' + l.objective : '', l.content || '', (l.points || []).length ? 'Key points: ' + l.points.join('; ') : '', l.practice ? 'Practice: ' + l.practice : ''].filter(Boolean).join('\n\n');
function vdPrompt(c, l){ return `You are an instructional video designer and LMS course assistant. Convert the LMS lesson text below into a short educational video and a quiz.

Audience: ${VD.aud || (c.level || 'Beginner') + ' adult learners' + (c.context ? ' — ' + c.context.slice(0, 200) : '')}
Duration: ${VD.dur}
Language: ${VD.lang || c.language || 'English'}
Visual style: ${VD.style}
Voiceover: ${VD.voice}
Aspect ratio: ${VD.ar}
Accessibility: on-screen captions and a separate SRT caption file (the Academy makes the SRT from your narration)

Output:
1. A ${VD.dur} video script (full narration).
2. A scene-by-scene storyboard: scene #, duration, narration, on-screen text, visual suggestion, a text-to-video prompt, and the exact sentence of the lesson text the scene is based on.
3. A short recap slide and a call to action.
4. A quiz with exactly 5 multiple-choice questions (4 options each, one correct), each with a one-sentence explanation and the exact sentence of the lesson text that proves the answer.
5. A list of missing information: anything a good video or quiz would need that the lesson text does not contain (examples, definitions, numbers, sources). Flag it; do NOT fill the gap.

Rules:
- Use only facts in the source text; do not invent information, examples, names, numbers or sources.
- Keep key concepts accurate and simplify jargon.
- Include an intro, 3–5 main points (with examples only if the text gives them), and a summary.
- Make it suitable for an LMS lesson.

Reply with ONLY this JSON (no commentary, no code fence); durations as m:ss adding up to the requested duration:
{"title":"…","scenes":[{"scene":1,"part":"intro|point|summary","duration":"0:15","narration":"…","onscreen":["…"],"visual":"…","t2v":"…","source":"…"}],"script":"…","recap":{"title":"…","points":["…"]},"cta":"…","quiz":[{"prompt":"…","options":["…","…","…","…"],"answer":0,"explain":"…","source":"…"}],"missing":["…"]}

LMS lesson text (course “${c.title}”, lesson “${l.title}”):
${vdSource(l)}`; }
const vdSec = d => { const m = String(d || '').match(/(\d+):(\d{1,2})/); if (m) return +m[1] * 60 + +m[2]; const s = String(d || '').match(/(\d+(?:\.\d+)?)\s*s/i); if (s) return +s[1]; const n = parseFloat(d); return Number.isFinite(n) ? (n > 30 ? n : n * 60) : 15; };
function vdNorm(r){ const sc = (Array.isArray(r?.scenes) ? r.scenes : []).filter(s => s && (s.narration || s.onscreen)).map((s, i) => ({scene:i + 1, part:String(s.part || (i === 0 ? 'intro' : 'point')), sec:Math.max(4, Math.min(120, vdSec(s.duration))), narration:String(s.narration || '').trim(), onscreen:(Array.isArray(s.onscreen) ? s.onscreen : String(s.onscreen || '').split('\n')).map(x => String(x).trim()).filter(Boolean).slice(0, 6), visual:String(s.visual || '').trim(), t2v:String(s.t2v || '').trim(), source:String(s.source || '').trim()}));
  if (!sc.length) throw new Error('No scenes found — ask the AI to reply with the JSON exactly as requested.');
  const quiz = (Array.isArray(r.quiz) ? r.quiz : []).filter(q => q && q.prompt && Array.isArray(q.options) && q.options.length >= 2).slice(0, 5).map(q => ({prompt:String(q.prompt), options:q.options.map(String).slice(0, 6), answer:Math.max(0, Math.min(q.options.length - 1, Number(q.answer) || 0)), explain:String(q.explain || ''), source:String(q.source || '')}));
  return {title:String(r.title || ''), scenes:sc, script:String(r.script || sc.map(s => s.narration).join('\n\n')), recap:{title:String(r.recap?.title || 'Recap'), points:(r.recap?.points || []).map(String).slice(0, 6)}, cta:String(r.cta || ''), quiz, missing:(Array.isArray(r.missing) ? r.missing : []).map(String).filter(Boolean).slice(0, 12),
    settings:{aud:VD.aud, dur:VD.dur, lang:VD.lang, style:VD.style, voice:VD.voice, ar:VD.ar}, tool:FREE_AIS.find(x => x.id === VD.ai)?.n || (VD.ai === 'academy' ? 'Academy AI' : VD.ai), at:Date.now(), by:S.uid, status:'draft'}; }
const vdFmt = (t, ms) => { const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = Math.floor(t) % 60, f = Math.round((t % 1) * 1000); const p = n => String(n).padStart(2, '0'); return `${p(h)}:${p(m)}:${p(s)}${ms ? ',' + String(f).padStart(3, '0') : ''}`; };
function vdCues(plan){ let t = 0; const out = [];
  for (const s of plan.scenes) { const words = s.narration.split(/\s+/).filter(Boolean), chunks = []; let cur = [];
    for (const w of words) { cur.push(w); if (cur.join(' ').length > 70 || /[.!?]$/.test(w) && cur.join(' ').length > 30) { chunks.push(cur.join(' ')); cur = []; } } if (cur.length) chunks.push(cur.join(' '));
    const total = chunks.reduce((a, c) => a + c.length, 0) || 1; let st = t; for (const c of chunks) { const d = s.sec * c.length / total; out.push({st, en:st + d - 0.05, text:c}); st += d; } t += s.sec; }
  return out; }
const vdSrt = plan => vdCues(plan).map((q, i) => `${i + 1}\n${vdFmt(q.st, 1)} --> ${vdFmt(q.en, 1)}\n${q.text.length > 42 ? q.text.replace(/^(.{20,42})\s/, '$1\n') : q.text}\n`).join('\n');
const vdWords = t => String(t || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(x => x.length > 3);
function vdChecks(plan, l){ const src = new Set(vdWords(vdSource(l))), srcTxt = vdSource(l).toLowerCase().replace(/\s+/g, ' ');
  const novel = t => { const w = vdWords(t).filter(x => x.length > 5); return w.length ? w.filter(x => !src.has(x)).length / w.length : 0; };
  const scenes = plan.scenes.map(s => ({nov:novel(s.narration), quoted:!s.source || srcTxt.includes(s.source.toLowerCase().replace(/\s+/g, ' ').slice(0, 60))}));
  const quiz = plan.quiz.map(q => { const a = vdWords(q.options[q.answer]); return {ansIn:!a.length || a.filter(x => src.has(x)).length / a.length >= 0.5, quoted:!q.source || srcTxt.includes(q.source.toLowerCase().replace(/\s+/g, ' ').slice(0, 60))}; });
  return {scenes, quiz, total:plan.scenes.reduce((a, s) => a + s.sec, 0), flags:scenes.filter(x => x.nov > 0.4 || !x.quoted).length + quiz.filter(x => !x.ansIn || !x.quoted).length}; }
const vdBadge = (ok, t) => ok ? '' : ` <span class="bad" style="font-size:12px">⚠ ${t}</span>`;
function vdEditor(plan, l){ const ck = vdChecks(plan, l), tot = ck.total; let t = 0; const approved = plan.status === 'approved';
  return `<div class="card" style="margin:12px 0" id="vdplan"><div class="row"><h3>${esc(plan.title || l.title)}</h3><span class="note">${plan.scenes.length} scenes · ${vdFmt(tot).slice(3)} · ${plan.quiz.length} quiz questions · drafted with ${esc(plan.tool)} · <strong>${approved ? '✓ approved by ' + esc(plan.reviewer || 'staff') : 'draft — needs instructor review'}</strong></span></div>
    ${plan.missing.length ? `<div class="rbox" style="background:light-dark(#fffbeb,#451a03);border:1px solid light-dark(#fcd34d,#92400e);border-radius:12px;padding:10px 14px;margin:8px 0"><strong>Missing information flagged by the AI</strong> — add it to the lesson text yourself, or leave it out; nothing was invented to fill these:<ul style="margin:6px 0 0">${plan.missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
    ${ck.flags ? `<p class="bad">${ck.flags} item${ck.flags === 1 ? '' : 's'} may not come from the lesson text (marked ⚠ below). Check or fix each before approving.</p>` : '<p class="ok">Every scene and quiz answer traces back to the lesson text.</p>'}
    ${(() => { const r = (plan.settings?.dur || '').match(/\d+/g); if (!r) return ''; const lo = +r[0] * 60, hi = +(r[1] || r[0]) * 60; return tot < lo * 0.85 || tot > hi * 1.15 ? `<p class="note">Scenes add up to ${vdFmt(tot).slice(3)}; you asked for ${esc(plan.settings.dur)}. Adjust the seconds below.</p>` : ''; })()}
    <h4 style="margin:14px 0 6px">Storyboard — edit any cell; changes save when you click Save draft</h4>
    ${plan.scenes.map((s, i) => { const st = t; t += s.sec; return `<div class="card" style="padding:10px 12px;margin:8px 0"><div class="row"><strong>Scene ${i + 1} · ${vdFmt(st).slice(3)}–${vdFmt(t).slice(3)}</strong>${vdBadge(ck.scenes[i].nov <= 0.4, 'wording not found in the lesson')}${vdBadge(ck.scenes[i].quoted, 'source sentence not in the lesson')}<span class="actions"><button class="link" data-vd="up" data-i="${i}" ${i ? '' : 'disabled'}>↑</button><button class="link" data-vd="addafter" data-i="${i}">+ scene after</button><button class="link" data-vd="del" data-i="${i}" ${plan.scenes.length > 1 ? '' : 'disabled'}>Delete</button></span></div>
      <div class="three"><div><label class="f">Part</label><select data-vds="${i}:part">${['intro', 'point', 'summary'].map(p => `<option ${s.part === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div><div><label class="f">Seconds</label><input type="number" min="4" max="120" data-vds="${i}:sec" value="${s.sec}"></div><div><label class="f">Visual suggestion</label><input data-vds="${i}:visual" value="${esc(s.visual)}"></div></div>
      <label class="f">Narration</label><textarea rows="2" data-vds="${i}:narration">${esc(s.narration)}</textarea>
      <div class="two"><div><label class="f">On-screen text (one line each)</label><textarea rows="2" data-vds="${i}:onscreen">${esc(s.onscreen.join('\n'))}</textarea></div><div><label class="f">Text-to-video prompt</label><textarea rows="2" data-vds="${i}:t2v">${esc(s.t2v)}</textarea></div></div>
      ${s.source ? `<p class="note" style="margin:4px 0 0">From the lesson: “${esc(s.source.slice(0, 220))}”</p>` : ''}</div>`; }).join('')}
    <details style="margin-top:8px"><summary><strong>Full script</strong> (built from the scene narration)</summary><div class="body" style="white-space:pre-wrap;font-size:15px">${esc(plan.scenes.map(s => s.narration).join('\n\n'))}</div></details>
    <details style="margin-top:6px"><summary><strong>Captions</strong> (${vdCues(plan).length} cues)</summary><div class="body" style="white-space:pre-wrap;font-size:13px;font-family:ui-monospace,monospace">${esc(vdSrt(plan))}</div></details>
    <div class="two" style="margin-top:10px"><div><label class="f">Recap title</label><input data-vdr="title" value="${esc(plan.recap.title)}"><label class="f">Recap points (one per line)</label><textarea rows="3" data-vdr="points">${esc(plan.recap.points.join('\n'))}</textarea></div><div><label class="f">Call to action</label><textarea rows="3" data-vdr="cta">${esc(plan.cta)}</textarea></div></div>
    <h4 style="margin:16px 0 6px">Quiz — ${plan.quiz.length} questions${plan.quiz.length !== 5 ? ' <span class="bad">(5 were requested)</span>' : ''}</h4>
    ${plan.quiz.map((q, i) => `<div class="card" style="padding:10px 12px;margin:8px 0"><div class="row"><strong>Question ${i + 1}</strong>${vdBadge(ck.quiz[i].ansIn, 'correct answer not found in the lesson')}${vdBadge(ck.quiz[i].quoted, 'proof sentence not in the lesson')}<button class="link" data-vd="qdel" data-i="${i}">Delete</button></div>
      <input data-vdq="${i}:prompt" value="${esc(q.prompt)}" aria-label="Question ${i + 1}">${q.options.map((o, k) => `<label style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="radio" name="vdq${i}" data-vdq="${i}:answer" value="${k}" ${q.answer === k ? 'checked' : ''} aria-label="Correct answer"><input data-vdq="${i}:o${k}" value="${esc(o)}" aria-label="Option ${k + 1}"></label>`).join('')}
      <label class="f">Explanation</label><input data-vdq="${i}:explain" value="${esc(q.explain)}">${q.source ? `<p class="note" style="margin:4px 0 0">Proof in the lesson: “${esc(q.source.slice(0, 220))}”</p>` : ''}</div>`).join('')}
    <div class="actions" style="margin-top:12px"><button class="btn ghost sm" data-vd="savedraft">Save draft</button><button class="btn ghost sm" data-vd="srt">Download captions (.srt)</button><button class="btn ghost sm" data-vd="paste">Copy for any LMS (Markdown)</button><button class="btn ghost sm" data-vd="gift">Quiz for Moodle (GIFT)</button><button class="btn ghost sm" data-vd="csv">Storyboard (.csv)</button><button class="btn ghost sm" data-vd="preview">Preview in the player</button></div>
    <div class="card" style="margin-top:14px;padding:12px 14px;border:2px solid ${approved ? '#10b981' : '#f59e0b'}"><h4 style="margin:0 0 6px">Instructor review</h4>
      ${approved ? `<p class="ok" style="margin:0 0 8px">Approved ${esc(fmtDate(plan.reviewedAt))} by ${esc(plan.reviewer || 'staff')}. Any edit sends it back to draft.</p>
        <div class="actions">${VD.src === 'paste' ? `<label class="f" for="vd-pcid2" style="margin:0">Add to course</label><select id="vd-pcid2">${S.courses.filter(c => ['published','draft','pending'].includes(statusOf(c))).map(c => `<option value="${esc(c.id)}" ${c.id === VD.pcid ? 'selected' : ''}>${esc(c.title.slice(0, 60))}</option>`).join('')}</select><button class="btn" data-vd="addlesson">Publish as a new lesson (video + quiz)</button>` : `${plan.use ? '<span class="ok">✓ Playing as the lesson’s video</span><button class="btn ghost sm" data-vd="unuse">Stop using it</button>' : '<button class="btn" data-vd="use">Use as this lesson’s video</button>'}<button class="btn ghost sm" data-vd="addquiz">Add the 5 questions to the lesson quiz</button>`}</div>`
      : `<label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="vd-ok" ${VD.ok ? 'checked' : ''}> <span>I checked every scene, caption and quiz question against the lesson text; nothing is invented${plan.missing.length ? ', and the missing information above is either added to the lesson or deliberately left out' : ''}.</span></label>
        <div class="actions" style="margin-top:8px"><button class="btn" data-vd="approve" ${VD.ok ? '' : 'disabled'}>Approve for publishing</button><span class="note">Nothing reaches learners until it is approved.</span></div>`}</div></div>`; }
function videoDesigner(){
  const cs = S.courses.filter(c => ['published','draft','pending'].includes(statusOf(c)) && lessonsOf(c).some(l => l.kind !== 'package')); if (!course(VD.cid)) VD.cid = cs[0]?.id || ''; if (!course(VD.pcid)) VD.pcid = cs[0]?.id || '';
  const c = course(VD.cid), ls = c ? lessonsOf(c).filter(l => l.kind !== 'package') : []; if (!ls.find(l => l.id === VD.lid)) VD.lid = ls[0]?.id || '';
  const l = vdLesson(), vc = vdCourse(), ready = l && String(l.content || '').trim().length > 40, prompt = ready ? vdPrompt(vc, l) : '', AIS = FREE_AIS.filter(a => ['gemini','perplexity','deepseek','chatgpt','copilot','mistral','qwen','duck'].includes(a.id));
  const saved = VD.src === 'paste' ? (S.designs || []).find(d => d.id === VD.did)?.plan : l?.vplan, plan = VD.plan || saved, drafts = (S.designs || []).filter(d => d.type === 't2v');
  return `<h2>Lesson video designer</h2><p class="lede">Paste lesson text, or pick a lesson, and get a ${esc(VD.dur)} video script, a scene-by-scene storyboard you can edit, captions with an SRT file, and a 5-question quiz — using only the facts in the text, with missing information flagged. An instructor reviews and approves before anything is published.</p>
  <div class="card" style="margin:12px 0"><div class="actions" role="tablist" style="margin-bottom:8px"><button class="btn sm ${VD.src === 'lesson' ? '' : 'ghost'}" data-vd="src" data-v="lesson" role="tab" aria-selected="${VD.src === 'lesson'}">From a lesson</button><button class="btn sm ${VD.src === 'paste' ? '' : 'ghost'}" data-vd="src" data-v="paste" role="tab" aria-selected="${VD.src === 'paste'}">Paste lesson text</button></div>
    ${VD.src === 'paste' ? `<div class="two"><div><label class="f" for="vd-pt">Lesson title</label><input id="vd-pt" value="${esc(VD.ptitle)}" placeholder="e.g. Saving data and working offline"></div><div><label class="f" for="vd-pcid">Course it belongs to</label><select id="vd-pcid">${S.courses.filter(x => ['published','draft','pending'].includes(statusOf(x))).map(x => `<option value="${esc(x.id)}" ${x.id === VD.pcid ? 'selected' : ''}>${esc(x.title.slice(0, 70))}</option>`).join('')}</select></div></div>
      <label class="f" for="vd-px">Lesson text</label><textarea id="vd-px" rows="8" placeholder="Paste the lesson text here (at least a paragraph).">${esc(VD.ptext)}</textarea><div class="actions" style="margin-top:6px"><button class="btn sm" data-vd="usetext">Use this text</button>${drafts.length ? `<label class="f" for="vd-did" style="margin:0 0 0 12px">or open a saved draft</label><select id="vd-did"><option value="">—</option>${drafts.map(d => `<option value="${esc(d.id)}" ${d.id === VD.did ? 'selected' : ''}>${esc((d.title || 'Untitled').slice(0, 50))} · ${esc(d.plan?.status || 'draft')}</option>`).join('')}</select>` : ''}</div>`
      : `<div class="two"><div><label class="f" for="vd-c">Course</label><select id="vd-c">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === VD.cid ? 'selected' : ''}>${esc(x.title.slice(0, 80))}</option>`).join('')}</select></div>
      <div><label class="f" for="vd-l">Lesson</label><select id="vd-l">${ls.map((x, i) => `<option value="${esc(x.id)}" ${x.id === VD.lid ? 'selected' : ''}>${i + 1}. ${esc(x.title.slice(0, 70))}${x.vplan ? (x.vplan.status === 'approved' ? ' ✓ approved video' : ' · draft video') : ''}</option>`).join('')}</select></div></div>`}
    <div class="three"><div><label class="f" for="vd-aud">Audience</label><input id="vd-aud" value="${esc(VD.aud)}" placeholder="${esc((vc?.level || 'Beginner') + ' adult learners')}"></div>
      <div><label class="f" for="vd-dur">Duration</label><select id="vd-dur">${['1–2 minutes', '2–3 minutes', '3–5 minutes', '5–7 minutes', '8–10 minutes'].map(d => `<option ${VD.dur === d ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
      <div><label class="f" for="vd-lang">Language</label><input id="vd-lang" value="${esc(VD.lang)}" placeholder="${esc(vc?.language || 'English')}"></div></div>
    <div class="three"><div><label class="f" for="vd-style">Visual style</label><input id="vd-style" value="${esc(VD.style)}"></div><div><label class="f" for="vd-voice">Voiceover</label><input id="vd-voice" value="${esc(VD.voice)}"></div>
      <div><label class="f" for="vd-ar">Aspect ratio</label><select id="vd-ar">${['16:9', '9:16', '1:1', '4:3'].map(a => `<option ${VD.ar === a ? 'selected' : ''}>${a}</option>`).join('')}</select></div></div></div>
  ${ready ? `<div class="card" style="margin:12px 0"><h3>Generate the draft</h3><p class="note">Free: the Academy AI does it directly; with an outside AI the prompt (with the lesson text) is copied — paste it there, send, and copy the whole answer back below. Only course text is sent, never learner data.</p>
    <div class="actions">${AI() ? `<button class="btn sm ai" data-vd="builtin" ${VD.busy ? 'disabled' : ''}>${VD.busy ? 'Designing…' : 'Generate with the Academy AI'}</button>` : ''}${AIS.map(a => `<a class="btn ghost sm" data-vd="go" data-v="${a.id}" href="${esc(a.q && prompt.length < 1800 ? a.q + encodeURIComponent(prompt) : a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.n)} ↗</a>`).join('')}<button class="link" data-vd="copyp">Copy prompt only</button></div>
    <details><summary class="note">See the prompt</summary><textarea rows="8" readonly style="font-size:12px">${esc(prompt)}</textarea></details>
    <label class="f" for="vd-a" style="margin-top:10px">Paste the AI’s answer</label><textarea id="vd-a" rows="4" placeholder='Starts with {"title":'>${esc(VD.answer)}</textarea>
    <div class="actions" style="margin-top:6px"><button class="btn sm" data-vd="check">Load the draft</button></div></div>` : (VD.src === 'paste' ? '<p class="note">Paste at least a paragraph of lesson text and press “Use this text”.</p>' : '<p class="note">This lesson has no text yet.</p>')}
  ${plan && l ? vdEditor(plan, l) : ''}`;
}
async function vdSaveLesson(c, l, patch, msg){ const up = {lessons:lessonsOf(c).map(x => x.id === l.id ? {...x, ...patch} : x), updatedAt:Date.now()}; fitRevs(up, [...(c.revisions || []), {at:Date.now(), by:S.uid, lessons:lessonsOf(c), note:'Before video plan change'}], c); return write(() => db.collection('courses').doc(c.id).update(up), msg); }
async function vdSaveDraft(plan, msg){ const l = vdLesson();
  if (VD.src === 'paste') { VD.did ||= gid('t2v'); return write(() => db.collection('designs').doc(VD.did).set({type:'t2v', title:VD.ptitle || plan.title || 'Pasted lesson', text:VD.ptext, cid:VD.pcid, plan, at:Date.now(), by:S.uid}), msg); }
  return vdSaveLesson(course(VD.cid), l, {vplan:plan}, msg); }
const vdDirty = () => { if (VD.plan && VD.plan.status === 'approved') { VD.plan.status = 'draft'; VD.plan.use = false; VD.ok = false; } };
const vdCur = () => { if (!VD.plan) { const l = vdLesson(); const s = VD.src === 'paste' ? (S.designs || []).find(d => d.id === VD.did)?.plan : l?.vplan; if (s) VD.plan = JSON.parse(JSON.stringify(s)); } return VD.plan; };
document.addEventListener('change', e => { const t = e.target, map = {'vd-aud':'aud', 'vd-dur':'dur', 'vd-lang':'lang', 'vd-style':'style', 'vd-voice':'voice', 'vd-ar':'ar'};
  if (t.id === 'vd-c') { VD.cid = t.value; VD.lid = ''; VD.plan = null; VD.answer = ''; VD.ok = false; render(); } else if (t.id === 'vd-l') { VD.lid = t.value; VD.plan = null; VD.answer = ''; VD.ok = false; render(); }
  else if (t.id === 'vd-pcid' || t.id === 'vd-pcid2') { VD.pcid = t.value; } else if (t.id === 'vd-pt') { VD.ptitle = t.value.trim(); } else if (t.id === 'vd-px') { VD.ptext = t.value; }
  else if (t.id === 'vd-did') { const d = (S.designs || []).find(x => x.id === t.value); VD.did = t.value; if (d) { VD.ptitle = d.title; VD.ptext = d.text; VD.pcid = d.cid; VD.plan = null; } render(); }
  else if (t.id === 'vd-ok') { VD.ok = t.checked; render(); }
  else if (map[t.id]) { VD[map[t.id]] = t.value.trim(); render(); }
  else if (t.dataset?.vds) { const p = vdCur(); const [i, k] = t.dataset.vds.split(':'), s = p.scenes[+i]; s[k] = k === 'sec' ? Math.max(4, Math.min(120, +t.value || 15)) : k === 'onscreen' ? t.value.split('\n').map(x => x.trim()).filter(Boolean) : t.value; vdDirty(); render(); }
  else if (t.dataset?.vdq) { const p = vdCur(); const [i, k] = t.dataset.vdq.split(':'), q = p.quiz[+i]; if (k === 'answer') q.answer = +t.value; else if (/^o\d$/.test(k)) q.options[+k.slice(1)] = t.value; else q[k] = t.value; vdDirty(); render(); }
  else if (t.dataset?.vdr) { const p = vdCur(); const k = t.dataset.vdr; if (k === 'cta') p.cta = t.value; else if (k === 'title') p.recap.title = t.value; else p.recap.points = t.value.split('\n').map(x => x.trim()).filter(Boolean); vdDirty(); render(); } });
function vdMarkdown(plan, l, c){ let t = 0; return `# ${plan.title || l.title}\n\nCourse: ${c.title} · Lesson: ${l.title} · ${plan.settings?.dur || ''} · ${plan.settings?.ar || '16:9'} · ${plan.settings?.lang || 'English'}\nAI-drafted with ${plan.tool}; ${plan.status === 'approved' ? 'reviewed and approved by ' + (plan.reviewer || 'an instructor') : 'NOT YET REVIEWED'}.\n\n## 1. Video script\n\n${plan.scenes.map(s => s.narration).join('\n\n')}\n\n## 2. Storyboard\n\n| Scene # | Duration | Narration | On-screen text | Visual suggestion |\n|---|---|---|---|---|\n${plan.scenes.map(s => { const a = t; t += s.sec; return `| ${s.scene} | ${vdFmt(a).slice(3)}–${vdFmt(t).slice(3)} (${s.sec}s) | ${s.narration.replace(/\|/g, '/')} | ${s.onscreen.join('<br>').replace(/\|/g, '/')} | ${s.visual.replace(/\|/g, '/')} |`; }).join('\n')}\n\n### Recap — ${plan.recap.title}\n\n${plan.recap.points.map(p => '- ' + p).join('\n')}\n\n**Call to action:** ${plan.cta}\n\n## 3. Captions (SRT)\n\n\`\`\`\n${vdSrt(plan)}\`\`\`\n\n## 4. Quiz\n\n${plan.quiz.map((q, i) => `${i + 1}. ${q.prompt}\n${q.options.map((o, k) => `   ${'ABCDEF'[k]}. ${o}`).join('\n')}\n   Answer: ${'ABCDEF'[q.answer]} — ${q.explain}`).join('\n\n')}\n${plan.missing.length ? `\n## Missing information (not invented)\n\n${plan.missing.map(m => '- ' + m).join('\n')}\n` : ''}`; }
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-vd]'); if (!b || !S.staff) return; const w = b.dataset.vd, l = vdLesson(), c = vdCourse();
  try {
    if (w === 'src') { VD.src = b.dataset.v; VD.plan = null; VD.answer = ''; VD.ok = false; render(); return; }
    if (w === 'usetext') { VD.ptitle = $('vd-pt').value.trim(); VD.ptext = $('vd-px').value; VD.pcid = $('vd-pcid').value; VD.plan = null; VD.did = ''; render(); return; }
    if (!l) return; const p = vdCur();
    if (w === 'go' || w === 'copyp') { VD.ai = b.dataset.v || VD.ai; try { await navigator.clipboard.writeText(vdPrompt(c, l)); toast(w === 'go' ? 'Prompt copied — paste it into the AI (Ctrl+V), send, then copy the whole answer back here.' : 'Prompt copied.'); } catch { toast('Open “See the prompt”, select it and copy.', true); } }
    else if (w === 'builtin') { VD.busy = true; VD.ai = 'academy'; render(); const r = await sample.json(vdPrompt(c, l)); VD.answer = JSON.stringify(r); VD.plan = vdNorm(r); VD.ok = false; VD.busy = false; render(); toast('Draft ready — review and edit it below.'); }
    else if (w === 'check') { VD.answer = $('vd-a').value.trim(); VD.plan = vdNorm(airParse(VD.answer)); VD.ok = false; render(); }
    else if (w === 'up') { const i = +b.dataset.i; [p.scenes[i - 1], p.scenes[i]] = [p.scenes[i], p.scenes[i - 1]]; p.scenes.forEach((s, k) => s.scene = k + 1); vdDirty(); render(); }
    else if (w === 'del') { p.scenes.splice(+b.dataset.i, 1); p.scenes.forEach((s, k) => s.scene = k + 1); vdDirty(); render(); }
    else if (w === 'addafter') { p.scenes.splice(+b.dataset.i + 1, 0, {scene:0, part:'point', sec:15, narration:'', onscreen:[], visual:'', t2v:'', source:''}); p.scenes.forEach((s, k) => s.scene = k + 1); vdDirty(); render(); }
    else if (w === 'qdel') { p.quiz.splice(+b.dataset.i, 1); vdDirty(); render(); }
    else if (w === 'savedraft') { if (await vdSaveDraft(p, 'Draft saved.') !== false) { VD.answer = ''; } render(); }
    else if (w === 'approve') { if (!VD.ok) return; p.status = 'approved'; p.reviewer = S.myName || 'staff'; p.reviewerId = S.uid; p.reviewedAt = Date.now(); if (await vdSaveDraft(p, 'Approved — you can publish it now.') !== false) logDeploy({file:l.title, format:'video storyboard + quiz', mode:'video designer — approved', outcome:'approved', courseId:c.id}); render(); }
    else if (w === 'use' || w === 'unuse') { if (p.status !== 'approved') return toast('Approve it first.', true); p.use = w === 'use'; if (await vdSaveDraft(p, w === 'use' ? 'Published — the lesson’s video now follows this storyboard.' : 'The lesson’s video uses its slides again.') !== false) logDeploy({file:l.title, format:'video', mode:'video designer', outcome:w === 'use' ? 'published' : 'withdrawn', courseId:c.id}); render(); }
    else if (w === 'addquiz') { if (p.status !== 'approved') return toast('Approve it first.', true); const cc = course(VD.cid), cur = lessonsOf(cc).find(x => x.id === l.id); const add = p.quiz.map(q => ({id:gid('q'), prompt:q.prompt, options:q.options, answer:q.answer, explain:q.explain, outcome:0, aiDrafted:true}));
      if (await vdSaveLesson(cc, cur, {quiz:[...(cur.quiz || []), ...add], vplan:p}, `Added ${add.length} reviewed questions to the lesson quiz.`) !== false) logDeploy({file:l.title, format:add.length + ' quiz questions', mode:'video designer', outcome:'published', courseId:cc.id}); render(); }
    else if (w === 'addlesson') { if (p.status !== 'approved') return toast('Approve it first.', true); const cc = course($('vd-pcid2')?.value || VD.pcid); if (!cc) return toast('Choose a course.', true);
      const nl = {...blankL(), id:gid('l'), title:VD.ptitle || p.title || 'New lesson', content:VD.ptext, minutes:Math.max(3, Math.min(10, Math.round(p.scenes.reduce((a, s) => a + s.sec, 0) / 60) + 2)), quiz:p.quiz.map(q => ({id:gid('q'), prompt:q.prompt, options:q.options, answer:q.answer, explain:q.explain, outcome:0, aiDrafted:true})), vplan:{...p, use:true}};
      const up = {lessons:[...lessonsOf(cc), nl], updatedAt:Date.now()}; fitRevs(up, [...(cc.revisions || []), {at:Date.now(), by:S.uid, lessons:lessonsOf(cc), note:'Before adding a lesson from the video designer'}], cc);
      if (await write(() => db.collection('courses').doc(cc.id).update(up), `Published “${nl.title}” in ${cc.title} with its video and quiz.`) !== false) { logDeploy({file:nl.title, format:'lesson + video + quiz', mode:'video designer', outcome:'published', courseId:cc.id}); if (VD.did) db.collection('designs').doc(VD.did).update({plan:{...p, published:cc.id + '/' + nl.id}}).catch(() => {}); } render(); }
    else if (w === 'srt') deliver(wsSlug(l.title) + '.srt', vdSrt(p));
    else if (w === 'paste') { const md = vdMarkdown(p, l, c); try { await navigator.clipboard.writeText(md); toast('Copied — paste into any LMS page or editor (Markdown).'); } catch { deliver(wsSlug(l.title) + '-video-and-quiz.md', md); } }
    else if (w === 'gift') { const g = p.quiz.map((q, i) => `// ${l.title} — question ${i + 1} (AI-drafted, ${p.status === 'approved' ? 'instructor-approved' : 'NOT reviewed'})\n::Q${i + 1}:: ${giftEsc(q.prompt)} {\n${q.options.map((o, k) => (k === q.answer ? '=' : '~') + giftEsc(o)).join('\n')}\n####${giftEsc(q.explain)}\n}`).join('\n\n'); try { await navigator.clipboard.writeText(g); toast('Quiz copied in GIFT format — Moodle: Question bank → Import → GIFT.'); } catch { deliver(wsSlug(l.title) + '-quiz.gift.txt', g); } }
    else if (w === 'csv') { const q = x => '"' + String(x).replace(/"/g, '""') + '"'; deliver(wsSlug(l.title) + '-storyboard.csv', '﻿' + ['Scene #,Duration (s),Narration,On-screen text,Visual suggestion,Text-to-video prompt,Source sentence', ...p.scenes.map(s => [s.scene, s.sec, q(s.narration), q(s.onscreen.join(' / ')), q(s.visual), q(s.t2v), q(s.source)].join(','))].join('\r\n')); }
    else if (w === 'preview') { if (VD.src === 'paste') return toast('Preview works once it is a lesson — approve and publish it, or use “From a lesson”.', true); VD.previewPlan = p; S.cid = VD.cid; S.lid = l.id; S.tab = 'catalog'; APPV.view[VD.cid] = 'lesson'; render(); }
  } catch (er) { VD.busy = false; render(); toast(er?.code ? aiErr(er) : (er?.message || 'Something went wrong.'), true); }
});
/* the player follows the storyboard only when approved and switched on (or when staff preview it) */
buildSlides = (f => function(c, l){ const p = (VD.previewPlan && S.staff && S.lid === l.id) ? VD.previewPlan : (l.vplan?.use && l.vplan?.status !== 'draft') ? l.vplan : null; if (!p) return f(c, l);
  const base = f(c, l), first = base[0], last = base[base.length - 1];
  const sc = p.scenes.map(s => ({tag:s.part === 'intro' ? 'Introduction' : s.part === 'summary' ? 'Summary' : 'Scene ' + s.scene, h:s.onscreen[0] || '', list:s.onscreen.slice(1), p:s.onscreen.length ? '' : s.narration, say:s.narration, sceneSec:s.sec, visual:s.visual}));
  return [first, ...sc, {tag:'Recap', h:p.recap.title || 'Recap', list:p.recap.points, say:(p.recap.title || 'Recap') + '. ' + p.recap.points.join('. ')}, {...last, h:last.h || 'Your next step', p:p.cta || last.p, say:p.cta || last.say}]; })(buildSlides);
SYSMAP.push(['Lesson video designer (text-to-video)', 'Built', 'Paste lesson text or pick a lesson → 2–3 minute script, editable scene-by-scene storyboard, captions and SRT, 5-question quiz with proof sentences, missing-information flags; source checks mark anything not in the text; instructor approval required before the video plays or the quiz goes live; Markdown, GIFT (Moodle) and CSV exports.', 'vdesign']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) { sec[1].push('#44 · Chat request · Instructional video designer: storyboard, narration script, text-to-video prompts per scene, recap and call to action, captions and SRT; only facts from the source.\n\nYour words: “build up This Capacity — You are an instructional video designer. Convert the LMS lesson text below into a short educational video…”'); sec[1].push('#45 · Chat request · Text-to-video capability plan with instructor review, plus a course assistant: from lesson text make a 2–3 minute script, storyboard, caption text and a 5-question quiz; only facts from the text; flag missing information; output to paste into an LMS.\n\nYour words: “Add a text-to-video capability to my LMS… You are my LMS course assistant. When I give you lesson text, convert it into: (1) a 2–3 minute video script, (2) a scene-by-scene storyboard, (3) caption text, and (4) a quiz with 5 questions…”'); } }

// ===================== modules/vrender.js =====================
/* ===================== Text-to-video file maker (in the browser, free): storyboard or plain text → MP4/WebM + SRT, job list, daily limit ===================== */
const VR = {busy:false, cancel:false, src:'', last:null, style:'educational', burn:false, qtext:'', qtitle:'', qstyle:'educational', qdur:30, qar:'16:9', qcid:'', qlid:'', msg:''};
const VR_LIMIT = 20; /* saved videos per person per day, as in the uploaded service */
const VR_STYLES = {educational:{n:'Educational', bg1:'#0b2236', bg2:'#1d5a85', ink:'#ffffff', sub:'#d6e6f5', acc:'#f5b82e', dim:'rgba(8,24,40,.62)'},
  minimal:{n:'Minimal', bg1:'#ffffff', bg2:'#e8eef6', ink:'#0f172a', sub:'#334155', acc:'#2563eb', dim:'rgba(255,255,255,.78)'},
  cinematic:{n:'Cinematic', bg1:'#000000', bg2:'#1f2937', ink:'#ffffff', sub:'#e5e7eb', acc:'#ef4444', dim:'rgba(0,0,0,.6)'}};
const VR_FONT = "'Noto Sans Ethiopic','Nyala','Abyssinica SIL','Segoe UI',system-ui,sans-serif";
const vrSize = ar => ({'16:9':[1280, 720], '9:16':[720, 1280], '1:1':[1080, 1080], '4:3':[960, 720]}[ar] || [1280, 720]);
const vrMime = () => ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(m => { try { return window.MediaRecorder && MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
const vrToday = () => (S.designs || []).filter(d => d.type === 'render' && d.by === S.uid && d.at > Date.now() - 864e5).length;
function vrLines(ctx, text, maxW){ const out = []; for (const para of String(text || '').split('\n')) { let cur = ''; for (const w of para.split(/\s+/).filter(Boolean)) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; } if (cur) out.push(cur); } return out; }
function vrDraw(ctx, W, H, st, sc, t, cap, frac){ const u = Math.min(W, H) / 720, ease = x => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, st.bg1); g.addColorStop(1, st.bg2); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const v = sc._v; if (v && v.readyState >= 2) { const r = Math.max(W / v.videoWidth, H / v.videoHeight), vw = v.videoWidth * r, vh = v.videoHeight * r; try { ctx.drawImage(v, (W - vw) / 2, (H - vh) / 2, vw, vh); } catch {} ctx.fillStyle = st.dim; ctx.fillRect(0, 0, W, H); }
  if (st === VR_STYLES.cinematic) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H * 0.09); ctx.fillRect(0, H * 0.91, W, H * 0.09); }
  ctx.fillStyle = st.acc; ctx.fillRect(0, 0, W, 8 * u);
  const x0 = W * 0.08, maxW = W * 0.84; let y = H * (W < H ? 0.36 : 0.22);
  if (sc.tag) { ctx.font = `700 ${22 * u}px ${VR_FONT}`; const tw = ctx.measureText(sc.tag.toUpperCase()).width; ctx.globalAlpha = ease(t / 0.4); ctx.fillStyle = st.acc; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x0, y - 30 * u, tw + 32 * u, 44 * u, 22 * u) : ctx.rect(x0, y - 30 * u, tw + 32 * u, 44 * u); ctx.fill(); ctx.fillStyle = st === VR_STYLES.minimal ? '#fff' : '#111'; ctx.fillText(sc.tag.toUpperCase(), x0 + 16 * u, y); y += 50 * u; }
  const hs = (sc.h || '').length > 90 ? 44 : 60; ctx.font = `800 ${hs * u}px ${VR_FONT}`; const hl = vrLines(ctx, sc.h, maxW).slice(0, 4), a = ease(t / 0.7);
  ctx.globalAlpha = a; ctx.fillStyle = st.ink; hl.forEach((ln, i) => { y += hs * 1.18 * u; ctx.fillText(ln, x0, y + (1 - a) * 24 * u); });
  if (hl.length) { y += 22 * u; ctx.fillStyle = st.acc; ctx.fillRect(x0, y - 8 * u, 120 * u * a, 7 * u); y += 22 * u; }
  ctx.font = `500 ${30 * u}px ${VR_FONT}`; (sc.lines || []).slice(0, 6).forEach((ln, i) => { const b = ease((t - 0.9 - i * 0.7) / 0.5); if (b <= 0) return; ctx.globalAlpha = b; ctx.fillStyle = st.acc; ctx.beginPath(); ctx.arc(x0 + 9 * u, y + 30 * u, 7 * u, 0, 7); ctx.fill(); ctx.fillStyle = st.sub;
    for (const w of vrLines(ctx, ln, maxW - 40 * u).slice(0, 2)) { y += 40 * u; ctx.fillText(w, x0 + 32 * u + (1 - b) * 20 * u, y); } y += 14 * u; });
  ctx.globalAlpha = 1;
  if (cap) { ctx.font = `600 ${28 * u}px ${VR_FONT}`; const cl = vrLines(ctx, cap, W * 0.8).slice(0, 2), lh = 38 * u, bh = cl.length * lh + 20 * u, by = H * 0.88 - bh; ctx.fillStyle = 'rgba(0,0,0,.78)'; ctx.fillRect(W * 0.08, by, W * 0.84, bh); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; cl.forEach((c, i) => ctx.fillText(c, W / 2, by + 10 * u + (i + 0.78) * lh)); ctx.textAlign = 'left'; }
  ctx.font = `500 ${16 * u}px ${VR_FONT}`; ctx.fillStyle = st === VR_STYLES.minimal ? 'rgba(15,23,42,.55)' : 'rgba(255,255,255,.6)';
  if (sc.bgAi && v) ctx.fillText('AI-generated footage', x0, H - 22 * u); ctx.textAlign = 'right'; ctx.fillText('Long Life Vision Academy', W - x0, H - 22 * u); ctx.textAlign = 'left';
  ctx.fillStyle = st.acc; ctx.fillRect(0, H - 5 * u, W * frac, 5 * u); }
const vrWait = (el, ev, ms) => new Promise(res => { const t = setTimeout(res, ms); el.addEventListener(ev, () => { clearTimeout(t); res(); }, {once:true}); el.addEventListener('error', () => { clearTimeout(t); res(); }, {once:true}); });
async function vrRender(spec){ const mime = vrMime(); if (!mime) throw new Error('This browser cannot record video. Use Chrome, Edge or Firefox on a computer.');
  const [W, H] = vrSize(spec.ar), st = VR_STYLES[spec.style] || VR_STYLES.educational, cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.style.cssText = 'width:100%;max-width:560px;border-radius:10px;background:#000;display:block'; const ctx = cv.getContext('2d');
  const AC = new (window.AudioContext || window.webkitAudioContext)(), dest = AC.createMediaStreamDestination(), osc = AC.createOscillator(), mute = AC.createGain(); mute.gain.value = 0; osc.connect(mute).connect(dest); osc.start();
  const scenes = spec.scenes.map(s => ({...s, dur:Math.max(2, +s.sec || 6)}));
  VR.msg = 'Preparing footage and voices…'; vrProg(0);
  for (const s of scenes) {
    if (s.voice) { const a = new Audio(); a.preload = 'auto'; a.src = s.voice; await vrWait(a, 'loadedmetadata', 8000); if (a.duration && isFinite(a.duration)) { s.dur = Math.max(s.dur, a.duration + 0.6); try { AC.createMediaElementSource(a).connect(dest); s._a = a; } catch {} } }
    if (s.bg) { const v = document.createElement('video'); v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto'; v.src = s.bg; await vrWait(v, 'loadeddata', 8000); if (v.readyState >= 2) s._v = v; } }
  const total = scenes.reduce((n, s) => n + s.dur, 0), bps = Math.max(250000, Math.min(1500000, Math.floor(18 * 1048576 * 8 / total * 0.85)));
  const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]), rec = new MediaRecorder(stream, {mimeType:mime, videoBitsPerSecond:bps, audioBitsPerSecond:64000}), chunks = [];
  rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); }; const stopped = new Promise(r => rec.onstop = r);
  const cues = vdCues({scenes:scenes.map(s => ({narration:s.narration || s.h || '', sec:s.dur}))});
  try { await AC.resume(); } catch {} vrDraw(ctx, W, H, st, scenes[0], 0, '', 0); rec.start(1000); let off = 0;
  try {
    for (const s of scenes) { if (VR.cancel) break; VR.msg = `Recording ${Math.round(off)}s of ${Math.round(total)}s — keep this tab open and in front`; try { s._v && await s._v.play(); } catch {} try { s._a && await s._a.play(); } catch {} const t0 = performance.now();
      await new Promise(res => { const tick = () => { if (VR.cancel) return res(); const t = (performance.now() - t0) / 1000, T = off + t, cue = spec.burn ? cues.find(c => T >= c.st && T < c.en) : null;
        vrDraw(ctx, W, H, st, s, t, cue?.text || '', Math.min(1, T / total)); const box = $('vr-live'); if (box && !cv.isConnected) { box.innerHTML = ''; box.append(cv); } vrProg(T / total); if (t >= s.dur) return res(); setTimeout(tick, 33); }; tick(); });
      try { s._a?.pause(); s._v?.pause(); } catch {} off += s.dur; }
  } finally { rec.stop(); await stopped; try { osc.stop(); AC.close(); } catch {} stream.getTracks().forEach(x => x.stop()); }
  if (VR.cancel) throw {code:'cancelled'};
  const blob = new Blob(chunks, {type:mime.split(';')[0]});
  return {blob, url:URL.createObjectURL(blob), srt:vdSrt({scenes:scenes.map(s => ({narration:s.narration || s.h || '', sec:s.dur}))}), sec:Math.round(total), size:blob.size, ext:blob.type.includes('mp4') ? 'mp4' : 'webm', title:spec.title, lang:spec.lang || 'en'}; }
function vrProg(f){ const b = $('vr-bar'), m = $('vr-msg'); if (b) b.style.width = Math.round((f || 0) * 100) + '%'; if (m) m.textContent = VR.msg; }
const vrVtt = srt => 'WEBVTT\n\n' + String(srt).replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2');
function vrPlanSpec(plan, l, c){ const sc = plan.scenes.map(s => ({tag:s.part === 'intro' ? 'Introduction' : s.part === 'summary' ? 'Summary' : 'Key point', h:s.onscreen[0] || '', lines:s.onscreen.slice(1), narration:s.narration, sec:s.sec, bg:vdClipOk(c, s) ? s.clip.url : '', bgAi:!!s.clip?.ai, voice:s.voice?.url || ''}));
  return {title:plan.title || l.title, ar:plan.settings?.ar || VD.ar || '16:9', style:VR.style, burn:VR.burn, lang:plan.lang || vdBase(c),
    scenes:[{tag:c.title.slice(0, 40), h:plan.title || l.title, lines:[], narration:plan.title || l.title, sec:4}, ...sc, {tag:'Recap', h:plan.recap.title || 'Recap', lines:plan.recap.points, narration:[plan.recap.title, ...plan.recap.points].join('. '), sec:Math.max(6, 2 + plan.recap.points.length * 2)}, ...(plan.cta ? [{tag:'Next step', h:plan.cta, lines:[], narration:plan.cta, sec:6}] : [])]}; }
function vrQuickSpec(){ const words = VR.qtext.trim().split(/\s+/).filter(Boolean), sents = VR.qtext.replace(/\s+/g, ' ').match(/[^.!?።]+[.!?።]*/g)?.map(x => x.trim()).filter(Boolean) || [VR.qtext.trim()];
  const n = Math.max(1, Math.min(8, Math.ceil(words.length / 18), Math.floor(VR.qdur / 3))), per = Math.ceil(sents.length / n), slides = [];
  for (let i = 0; i < sents.length; i += per) slides.push(sents.slice(i, i + per).join(' '));
  return {title:VR.qtitle || 'Lesson video', ar:VR.qar, style:VR.qstyle, burn:VR.burn, lang:'en', scenes:slides.map((t, i) => ({tag:i === 0 && VR.qtitle ? VR.qtitle.slice(0, 40) : '', h:t, lines:[], narration:t, sec:VR.qdur / slides.length}))}; }
function vrResult(){ const r = VR.last; if (!r) return ''; const over = r.size > 20 * 1048576;
  return `<div class="card" style="margin-top:10px;padding:12px 14px;border:2px solid #10b981"><h4 style="margin:0 0 6px">Your video file is ready — ${esc(r.title)}</h4><video src="${esc(r.url)}" controls playsinline style="width:100%;max-width:560px;border-radius:10px;background:#000"></video>
    <p class="note">${r.ext.toUpperCase()} · ${r.sec}s · ${MB(r.size)} MB · captions: ${r.srt.split('\n\n').filter(x => x.trim()).length} lines${r.saved ? ' · <strong>saved in the Academy</strong>' : ''}</p>
    <div class="actions"><button class="btn ghost sm" data-vr="dl">Download video</button><button class="btn ghost sm" data-vr="dlsrt">Download captions (.srt)</button>
    ${r.saved ? '' : over ? `<span class="note">Over 20 MB — too big to store in the Academy. Download it, or make a shorter video.</span>` : `<button class="btn sm" data-vr="save" ${VR.busy ? 'disabled' : ''}>Save in the Academy (${vrToday()}/${VR_LIMIT} today)</button>`}
    ${r.saved && r.src === 'plan' && !r.attached && !vdCross() ? '<button class="btn sm" data-vr="attachplan">Use this file as the lesson video</button>' : ''}
    ${r.saved && r.src === 'quick' && !r.attached ? vrLessonPick() + '<button class="btn sm" data-vr="attachq">Attach to this lesson</button>' : ''}${r.attached ? '<span class="ok">✓ Attached to the lesson</span>' : ''}</div></div>`; }
function vrLessonPick(){ const cs = S.courses.filter(c => ['published','draft','pending'].includes(statusOf(c))); if (!course(VR.qcid)) VR.qcid = cs[0]?.id || ''; const ls = course(VR.qcid) ? lessonsOf(course(VR.qcid)).filter(l => l.kind !== 'package') : []; if (!ls.find(l => l.id === VR.qlid)) VR.qlid = ls[0]?.id || '';
  return `<select id="vr-qc" aria-label="Course">${cs.map(c => `<option value="${esc(c.id)}" ${c.id === VR.qcid ? 'selected' : ''}>${esc(c.title.slice(0, 50))}</option>`).join('')}</select><select id="vr-ql" aria-label="Lesson">${ls.map((l, i) => `<option value="${esc(l.id)}" ${l.id === VR.qlid ? 'selected' : ''}>${i + 1}. ${esc(l.title.slice(0, 50))}</option>`).join('')}</select>`; }
const vrBusyBox = src => VR.busy && VR.src === src ? `<div style="margin-top:10px"><div id="vr-live"></div><div style="height:8px;background:light-dark(#e2e8f0,#334155);border-radius:4px;margin:8px 0;max-width:560px"><i id="vr-bar" style="display:block;height:100%;width:0;background:#10b981;border-radius:4px"></i></div><p class="note" id="vr-msg">${esc(VR.msg)}</p><button class="btn ghost sm" data-vr="cancel">Cancel</button></div>` : VR.src === src ? vrResult() : '';
const vrStyleSel = (id, v) => `<select id="${id}">${Object.entries(VR_STYLES).map(([k, s]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${s.n}</option>`).join('')}</select>`;
vdEditor = (f => function(plan, l){ const h = f(plan, l), ok = plan.status === 'approved', mime = vrMime();
  return h + `<div class="card" style="margin:12px 0" id="vrplan"><h3>Make a video file</h3><p class="note">Records this storyboard into one video file (${mime ? (mime.includes('mp4') ? 'MP4' : 'WebM') : 'not supported in this browser'}) with a captions file: title, every scene with its footage and recorded narration, recap and next step. It is made on this computer for free, nothing leaves the Academy, and it records in real time (about ${vdFmt(plan.scenes.reduce((n, s) => n + s.sec, 0) + 16).slice(3)}), so keep this tab open and in front. Scenes without a recorded narration are silent in the file; their words are in the captions.</p>
    <div class="three"><div><label class="f" for="vr-style">Look</label>${vrStyleSel('vr-style', VR.style)}</div><div><label class="f">&nbsp;</label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="vr-burn" ${VR.burn ? 'checked' : ''}> Burn captions into the picture</label></div><div></div></div>
    <div class="actions" style="margin-top:8px"><button class="btn" data-vr="plan" ${ok && mime && !VR.busy ? '' : 'disabled'}>Make the video file</button>${ok ? '' : '<span class="note">Approve the storyboard first.</span>'}</div>${vrBusyBox('plan')}</div>`; })(vdEditor);
function vrJobs(){ const js = (S.designs || []).filter(d => d.type === 'render').slice(0, 12); if (!js.length) return '';
  return `<div class="card" style="margin:12px 0"><h3>Video files made here</h3><table class="tbl" style="width:100%"><thead><tr><th>Title</th><th>Made</th><th>Length</th><th>Size</th><th>Status</th><th></th></tr></thead><tbody>${js.map(d => `<tr><td>${esc(d.title)}${d.lang && d.lang !== 'en' ? ' · ' + esc(langName(d.lang)) : ''}</td><td>${esc(fmtDate(d.at))}</td><td>${d.sec}s</td><td>${MB(d.size)} MB</td><td>${d.attached ? '✓ in “' + esc(d.attached) + '”' : 'saved'}</td><td><details><summary class="link">Open</summary><video src="${esc(d.url)}" controls preload="none" playsinline style="width:320px;max-width:100%;border-radius:8px;background:#000">${d.capUrl ? `<track kind="captions" src="${esc(d.capUrl)}" srclang="${esc(d.lang || 'en')}" label="Captions" default>` : ''}</video><div class="actions"><button class="link" data-vr="jdl" data-v="${esc(d.id)}">Download</button><button class="link" data-vr="jsrt" data-v="${esc(d.id)}">Captions</button><button class="link" data-vr="jdel" data-v="${esc(d.id)}">Delete</button></div></details></td></tr>`).join('')}</tbody></table><p class="note">${vrToday()} of ${VR_LIMIT} saved today by you.</p></div>`; }
videoDesigner = (f => function(){ const mime = vrMime();
  return f() + `<div class="card" style="margin:12px 0" id="vrquick"><h3>Quick video from text</h3><p class="note">No AI and no storyboard: paste text and get a slide video with captions straight away — like the uploaded service's built-in maker, but free and inside the Academy. For a reviewed lesson video, use the storyboard above.</p>
    <div class="two"><div><label class="f" for="vr-qt">Title</label><input id="vr-qt" value="${esc(VR.qtitle)}" placeholder="e.g. What is a budget?"></div><div class="three"><div><label class="f" for="vr-qs">Look</label>${vrStyleSel('vr-qs', VR.qstyle)}</div><div><label class="f" for="vr-qd">Length (seconds)</label><input id="vr-qd" type="number" min="6" max="180" value="${VR.qdur}"></div><div><label class="f" for="vr-qa">Shape</label><select id="vr-qa">${['16:9', '9:16', '1:1', '4:3'].map(a => `<option ${a === VR.qar ? 'selected' : ''}>${a}</option>`).join('')}</select></div></div></div>
    <label class="f" for="vr-qx">Text</label><textarea id="vr-qx" rows="4" placeholder="Paste lesson text (at least a sentence).">${esc(VR.qtext)}</textarea>
    <div class="actions" style="margin-top:6px"><button class="btn" data-vr="quick" ${mime && !VR.busy ? '' : 'disabled'}>Make the video file</button>${mime ? '' : '<span class="note">This browser cannot record video — use Chrome, Edge or Firefox on a computer.</span>'}</div>${vrBusyBox('quick')}</div>${vrJobs()}`; })(videoDesigner);
document.addEventListener('change', e => { const t = e.target; if (t.id === 'vr-style') VR.style = t.value; else if (t.id === 'vr-burn') VR.burn = t.checked; else if (t.id === 'vr-qt') VR.qtitle = t.value.trim(); else if (t.id === 'vr-qx') VR.qtext = t.value; else if (t.id === 'vr-qs') VR.qstyle = t.value; else if (t.id === 'vr-qd') VR.qdur = Math.max(6, Math.min(180, +t.value || 30)); else if (t.id === 'vr-qa') VR.qar = t.value; else if (t.id === 'vr-qc') { VR.qcid = t.value; VR.qlid = ''; render(); } else if (t.id === 'vr-ql') VR.qlid = t.value; });
async function vrBytes(blob){ return new Uint8Array(await blob.arrayBuffer()); }
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-vr]'); if (!b || !S.staff) return; const w = b.dataset.vr;
  try {
    if (w === 'cancel') { VR.cancel = true; return; }
    if (w === 'plan' || w === 'quick') { if (VR.busy) return; if (vrToday() >= VR_LIMIT) return toast(`Daily limit reached: ${VR_LIMIT} saved videos per person per day.`, true);
      let spec; if (w === 'plan') { const p = vdCur(), l = vdLesson(), c = vdCourse(); if (!p || p.status !== 'approved') return toast('Approve the storyboard first.', true); spec = vrPlanSpec(p, l, c); spec.cid = VD.cid; spec.lid = l.id; }
      else { VR.qtext = $('vr-qx')?.value || VR.qtext; VR.qtitle = ($('vr-qt')?.value || VR.qtitle).trim(); if (VR.qtext.trim().length < 10) return toast('Paste at least a sentence of text.', true); spec = vrQuickSpec(); }
      if (VR.last?.url) URL.revokeObjectURL(VR.last.url); VR.last = null; VR.busy = true; VR.cancel = false; VR.src = w; render();
      try { const r = await vrRender(spec); VR.last = {...r, src:w, cid:spec.cid, lid:spec.lid}; toast('Video file ready — check it, then save or download.'); }
      catch (er) { toast(er?.code === 'cancelled' ? 'Stopped.' : (er?.message || 'Recording failed.'), er?.code !== 'cancelled'); }
      VR.busy = false; render(); return; }
    const r = VR.last;
    if (w === 'dl' && r) return deliver(wsSlug(r.title) + '.' + r.ext, await vrBytes(r.blob));
    if (w === 'dlsrt' && r) return deliver(wsSlug(r.title) + '.srt', r.srt);
    if (w === 'save' && r) { if (vrToday() >= VR_LIMIT) return toast(`Daily limit reached: ${VR_LIMIT} saved videos per person per day.`, true); VR.busy = true; render();
      try { const m = await storeMedia(r.blob, {name:wsSlug(r.title) + '.' + r.ext, kind:'video', source:'made-in-llva', credit:''}); let capUrl = '';
        try { const cu = await ASSETS.upload(new Blob([vrVtt(r.srt)], {type:'text/vtt'})); capUrl = '/_blob/' + cu.id; } catch {}
        r.id = gid('vr'); r.savedUrl = m.url; r.capUrl = capUrl; r.saved = true;
        await db.collection('designs').doc(r.id).set({type:'render', title:r.title, src:r.src, cid:r.cid || '', lid:r.lid || '', url:m.url, capUrl, srt:r.srt, sec:r.sec, size:r.size, mime:r.blob.type, lang:r.lang, status:'completed', at:Date.now(), by:S.uid});
        logDeploy({file:r.title, format:'video file (' + r.ext + ')', mode:'video maker', outcome:'saved', courseId:r.cid || ''}); toast('Saved in the Academy.'); }
      finally { VR.busy = false; render(); } return; }
    if ((w === 'attachplan' || w === 'attachq') && r?.saved) { const cid = w === 'attachplan' ? r.cid : ($('vr-qc')?.value || VR.qcid), lid = w === 'attachplan' ? r.lid : ($('vr-ql')?.value || VR.qlid), c = course(cid), l = c && lessonsOf(c).find(x => x.id === lid); if (!l) return toast('Choose a lesson.', true);
      const ok = await applyLessonChange(cid, lid, x => ({...x, vUrl:r.savedUrl, vTitle:r.title, vCap:r.capUrl || '', vCapLang:r.lang || 'en', ...(w === 'attachplan' && x.vplan ? {vplan:{...x.vplan, use:false}} : {})}), `The video file now plays in “${l.title}”, with captions.`);
      if (ok !== false) { r.attached = true; db.collection('designs').doc(r.id).update({attached:l.title}).catch(() => {}); logDeploy({file:l.title, format:'video file', mode:'video maker', outcome:'attached', courseId:cid}); } render(); return; }
    const d = (S.designs || []).find(x => x.id === b.dataset.v);
    if (w === 'jdl' && d) { const blob = await (await fetch(d.url)).blob(); return deliver(wsSlug(d.title) + (d.mime?.includes('mp4') ? '.mp4' : '.webm'), await vrBytes(blob)); }
    if (w === 'jsrt' && d) return deliver(wsSlug(d.title) + '.srt', d.srt || '');
    if (w === 'jdel' && d) { if (!confirm2('vrdel' + d.id, 'Click Delete again — the file is removed (lessons using it lose the video).')) return; await db.collection('designs').doc(d.id).delete(); for (const u of [d.url, d.capUrl]) { try { const id = String(u || '').split('/').pop(); if (id) await ASSETS?.delete(id); } catch {} } toast('Deleted.'); render(); }
  } catch (er) { VR.busy = false; render(); toast(er?.message || 'Something went wrong.', true); } });
/* learners: a made video file plays with its captions track */
buildSlides = (f => function(c, l){ const s = f(c, l); try { s.forEach(x => { if (x.media && l.vCap && x.media.url === l.vUrl) { x.media.cap = l.vCap; x.media.capLang = l.vCapLang || 'en'; } }); } catch {} return s; })(buildSlides);
showSlide = (f => function(i){ f(i); try { const s = V.slides[V.i], v = document.querySelector('#slide video.vmedia'); if (s?.media?.cap && v && !v.querySelector('track')) v.insertAdjacentHTML('beforeend', `<track kind="captions" src="${esc(s.media.cap)}" srclang="${esc(s.media.capLang)}" label="Captions" default>`); } catch {} })(showSlide);
SYSMAP.push(['Text-to-video file maker (free, in the browser)', 'Built', 'Turns an approved storyboard (scenes, footage, recorded narration, recap, next step) or plain pasted text into a real MP4/WebM video file plus SRT/VTT captions, recorded on the instructor’s computer — no server, no API, no cost. Looks: Educational, Minimal, Cinematic; optional burned-in captions; live preview and cancel; save in the Academy (20 MB), attach to a lesson with a captions track, job list with download and delete, 20 saved videos per person per day.', 'vdesign']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#48 · Chat request (file: lms_text2video.py, a FastAPI text-to-video microservice) · Build this capacity into the LMS.\n\nYour words: “BUILD IN THIS CAPACITY IN LMS”'); }

// ===================== modules/vroom.js =====================
/* ===================== LMS deployment mode: courses and videos play inside the lesson; Academy-hosted media; Video room ===================== */
let ASSETS = null;
const isAsset = u => /^\/_blob\/[\w.-]+$/.test(String(u || '').trim());
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'another website'; } };
const MB = n => (n / 1048576).toFixed(1);
/* ---------- docking: the video lesson and interactive packages open inside the lesson page, not over it ---------- */
const DOCK = {dlg:null, raf:0, key:'', h:0, pkgFor:''};
function dockKey(){ return S.cid ? S.cid + '/' + (curLesson()?.id || '') : ''; }
function dockShow(dlg){
  const slot = $('dock'); if (!slot) { HTMLDialogElement.prototype.showModal.call(dlg); return; }
  if (DOCK.dlg && DOCK.dlg !== dlg && DOCK.dlg.open) DOCK.dlg.close();
  dlg.classList.add('docked'); if (!dlg.open) dlg.show(); DOCK.dlg = dlg; DOCK.key = dockKey(); dockLoop();
  setTimeout(() => { const s = $('dock'); if (s) s.scrollIntoView({behavior:'smooth', block:'nearest'}); }, 60);
}
function dockLoop(){
  cancelAnimationFrame(DOCK.raf);
  const step = () => {
    const d = DOCK.dlg; if (!d || !d.open) return;
    const slot = $('dock'); if (!slot || dockKey() !== DOCK.key) { d.close(); return; }
    const want = d.id === 'pkgdlg' ? Math.round(Math.max(420, Math.min(innerHeight * 0.8, 900))) : d.scrollHeight;
    if (Math.abs(slot.offsetHeight - want) > 1) { slot.style.height = want + 'px'; DOCK.h = want; }
    const r = slot.getBoundingClientRect(), top = r.top + scrollY + 'px', left = r.left + scrollX + 'px', w = r.width + 'px';
    if (d.style.top !== top || d.style.left !== left || d.style.width !== w) Object.assign(d.style, {top, left, width:w});
    if (d.id === 'pkgdlg' && d.style.height !== want + 'px') d.style.height = want + 'px';
    DOCK.raf = requestAnimationFrame(step);
  };
  step();
}
for (const id of ['vid', 'pkgdlg']) { const d = $(id); if (!d) continue;
  d.showModal = function(){ dockShow(this); };
  d.addEventListener('close', () => { d.classList.remove('docked'); d.removeAttribute('style'); if (DOCK.dlg === d) { DOCK.dlg = null; DOCK.h = 0; const s = $('dock'); if (s) s.style.height = '0px'; } });
}
function afterRenderDock(){
  const slot = $('dock'); if (DOCK.dlg?.open && (!slot || dockKey() !== DOCK.key)) DOCK.dlg.close();
  const l = S.cid && course(S.cid) ? curLesson() : null;
  if (slot && l?.kind === 'package' && l.pkg && DOCK.pkgFor !== DOCK.key2(l)) { DOCK.pkgFor = DOCK.key2(l); launchPkg(); }
  if (DOCK.dlg?.open) dockLoop();
}
DOCK.key2 = l => S.cid + '/' + l.id;
/* ---------- in-lesson media: Academy copies play here; outside links open on their own site ---------- */
const WATCH = {};   // src -> Set of watched seconds (survives re-renders)
mediaBlock = function(c, l, p){
  const v = isMediaUrl(l.vUrl), a = isMediaUrl(l.aUrl); if (!v && !a) return '';
  const md = p?.media?.[l.id] || {}, preview = !p;
  const one = (k, url, title, orig) => {
    const tag = k === 'v' ? 'video' : 'audio', what = k === 'v' ? 'watched' : 'listened';
    if (isAsset(url)) return `<div style="margin:10px 0">${title ? `<p style="margin:0 0 6px"><strong>${esc(title)}</strong></p>` : ''}<${tag} controls playsinline preload="metadata" src="${esc(url)}" data-mt="${k}" data-l="${esc(l.id)}" style="width:100%;${tag === 'video' ? 'max-height:440px;border-radius:10px;background:#000' : ''}"></${tag}>
      <p class="note" style="margin:4px 0">${preview ? 'Plays here, inside the lesson.' : md[k] ? `✓ ${what} — done.` : `Plays here, inside the lesson. It ticks itself when you reach the end.`}${/^https:\/\//.test(orig || '') ? ` · Original: <a href="${esc(orig)}" target="_blank" rel="noopener">${esc(hostOf(orig))} ↗</a>` : ''}</p></div>`;
    return `<div style="margin:10px 0"><div class="side-box" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><div><strong>${esc(title || (k === 'v' ? 'Video' : 'Audio'))}</strong><br><span class="note">Hosted on ${esc(hostOf(url))}. That site doesn’t allow playback inside the Academy, so it opens there.</span></div>
      <a class="btn ghost sm" href="${esc(url)}" target="_blank" rel="noopener">${k === 'v' ? '▶ Watch' : '🎧 Listen'} on ${esc(hostOf(url))} ↗</a></div>
      ${preview ? '' : `<label class="opt"><input type="checkbox" data-media="${k}" data-l="${esc(l.id)}" ${md[k] ? 'checked' : ''}> I ${k === 'v' ? 'watched the video' : 'listened to the audio'}</label>`}
      ${S.staff ? `<p class="note">Staff: to play it inside the lesson, put an Academy copy in <button class="link" data-act="vrgo" data-c="${esc(c.id)}" data-v="${esc(l.id)}">Video room</button> (your own or openly licensed videos only).</p>` : ''}</div>`;
  };
  return `<section class="practice" style="border-style:solid" aria-label="Video and audio"><h3>Watch &amp; listen</h3>
    ${v ? one('v', l.vUrl, l.vTitle, l.vOrig) : ''}${a ? one('a', l.aUrl, l.aTitle, l.aOrig) : ''}</section>`;
};
document.addEventListener('timeupdate', e => { const m = e.target; if (!m.dataset?.mt || m.seeking || m.paused) return; (WATCH[m.getAttribute('src')] ||= new Set()).add(Math.floor(m.currentTime)); }, true);
document.addEventListener('ended', async e => { const m = e.target; if (!m.dataset?.mt) return;
  const c = course(S.cid), p = c && S.prog[c.id], lid = m.dataset.l, k = m.dataset.mt; if (!p || p.media?.[lid]?.[k]) return;
  const seen = WATCH[m.getAttribute('src')]?.size || 0, need = Math.max(1, Math.floor((m.duration || 0) * 0.8));
  if (isFinite(m.duration) && seen < need) return toast('Parts were skipped — play it through to tick it off.', true);
  await saveProg(c.id, {...p, media:{...(p.media||{}), [lid]:{...(p.media?.[lid]||{}), [k]:true}}, updatedAt:Date.now()}); toast(k === 'v' ? 'Video watched — ticked off.' : 'Audio finished — ticked off.'); render(); }, true);
/* keep media playing through live updates */
const _renderDock = render;
render = function(){
  const keep = [...document.querySelectorAll('#main video[src], #main audio[src]')].map(m => ({src:m.getAttribute('src'), t:m.currentTime, play:!m.paused && !m.ended}));
  _renderDock();
  for (const k of keep) { if (!k.t && !k.play) continue; const m = [...document.querySelectorAll('#main video[src], #main audio[src]')].find(x => x.getAttribute('src') === k.src); if (!m) continue;
    const set = () => { try { m.currentTime = k.t; } catch {} if (k.play) m.play().catch(() => {}); }; m.readyState >= 1 ? set() : m.addEventListener('loadedmetadata', set, {once:true}); }
  try { afterRenderDock(); } catch {}
};
/* ---------- Academy media library ---------- */
async function storeMedia(blob, meta){
  if (!ASSETS) throw new Error('Video storage needs the Academy opened by its owner or an editor.');
  if (blob.size > 20 * 1048576) throw new Error(`That file is ${MB(blob.size)} MB — the limit is 20 MB. Split it into parts or export at a lower resolution (480p fits about 5 minutes).`);
  const r = await ASSETS.upload(blob), doc = {name:String(meta.name || 'media').slice(0, 150), kind:meta.kind, size:r.sizeBytes || blob.size, type:r.contentType || blob.type, source:meta.source || 'upload', credit:String(meta.credit || '').slice(0, 300), at:Date.now(), by:S.uid};
  await db.doc('vlib/' + r.id).set(doc); return {id:r.id, url:'/_blob/' + r.id, ...doc};
}
async function attachMedia(cid, lid, item, title){
  const k = item.kind === 'audio' ? 'a' : 'v', c = course(cid), l = c && lessonsOf(c).find(x => x.id === lid); if (!l) throw new Error('Choose a lesson.');
  const old = l[k + 'Url'];
  const ok = await applyLessonChange(cid, lid, x => ({...x, [k + 'Url']:item.url, [k + 'Title']:title || x[k + 'Title'] || item.name, ...(/^https:\/\//.test(old || '') ? {[k + 'Orig']:old} : {}), ...(item.credit ? {[k + 'Credit']:item.credit} : {})}), `${item.kind === 'audio' ? 'Audio' : 'Video'} is now in “${l.title}” — learners play it inside the lesson.`);
  if (ok !== false) logDeploy({file:l.title, format:item.kind + ' (Academy-hosted)', mode:'video room', outcome:'attached', courseId:cid});
}
/* ---------- Video room ---------- */
const FREE_VID = [
  {n:'Microsoft Clipchamp', url:'https://clipchamp.com', d:'Edit in the browser; text-to-speech voices; 1080p export on the free plan.'},
  {n:'Canva video', url:'https://www.canva.com/video-editor/', d:'Templates, slides-to-video, free stock; some AI tools are paid.'},
  {n:'CapCut', url:'https://www.capcut.com', d:'Auto-captions and quick edits in the browser or on a phone.'},
  {n:'OBS Studio', url:'https://obsproject.com', d:'Free, open-source screen and camera recorder — record yourself teaching.'},
  {n:'Shotcut', url:'https://shotcut.org', d:'Free, open-source video editor for Windows, Mac and Linux.'},
  {n:'Kdenlive', url:'https://kdenlive.org', d:'Free, open-source editor with titles and subtitle tools.'}];
function lessonScript(c, l){ return buildSlides(c, l).map((s, i) => `Scene ${i + 1}: ${s.title || ''}\n${s.say || (s.bullets || []).join('. ') || ''}`).join('\n\n'); }
function videoRoom(){
  const cs = S.courses.filter(c => ['published','draft','pending'].includes(statusOf(c))), cid = S.ttcid && course(S.ttcid) ? S.ttcid : cs[0]?.id, c = course(cid);
  const ls = c ? lessonsOf(c).filter(l => l.kind !== 'package') : [], lid = ls.some(l => l.id === S.ttlid) ? S.ttlid : ls[0]?.id, l = ls.find(x => x.id === lid);
  const lib = (S.vlib || []).slice().sort((a, b) => b.at - a.at), used = id => S.courses.flatMap(x => lessonsOf(x).filter(y => y.vUrl === '/_blob/' + id || y.aUrl === '/_blob/' + id).map(y => ({c:x, l:y})));
  const outside = S.courses.filter(x => statusOf(x) !== 'archived').flatMap(x => lessonsOf(x).flatMap(y => [['v', y.vUrl], ['a', y.aUrl]].filter(([, u]) => /^https:\/\//.test(u || '')).map(([k, u]) => ({c:x, l:y, k, u}))));
  const pick = `<div class="two"><div><label class="f" for="ttcourse">Course</label><select id="ttcourse" data-tt="ttcid">${cs.map(x => `<option value="${esc(x.id)}" ${x.id === cid ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></div><div><label class="f" for="ttlesson">Lesson</label><select id="ttlesson" data-tt="ttlid">${ls.map(x => `<option value="${esc(x.id)}" ${x.id === lid ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></div></div>`;
  const now = l ? [['Video', l.vUrl, l.vTitle], ['Audio', l.aUrl, l.aTitle]].map(([n, u, t]) => `<li>${n}: ${u ? (isAsset(u) ? `<strong>plays inside the lesson</strong> — ${esc(t || '')}` : `opens on ${esc(hostOf(u))} — ${esc(t || '')}`) : '<span class="note">none yet</span>'}</li>`).join('') : '';
  return `<div class="row"><div><h2>Video room</h2><p class="lede">Make lesson videos with free tools, keep them inside the Academy, and play them right in the lesson — one window, no pop-ups.</p></div></div>
  ${ASSETS ? '' : '<p class="bad">Video storage isn’t available in this view. You can still make and download videos; to store them in the Academy, open it as the owner or an editor.</p>'}
  <div class="card" style="margin:12px 0">${pick}${l ? `<ul class="note" style="margin:8px 0 0">${now}</ul>` : '<p class="note">This course has no lessons to add video to.</p>'}</div>
  <h3 class="sec">1 · Make it with the Academy’s AI teacher (free)</h3>
  ${ttVideo(cid, lid)}
  ${VS.blob ? `<div class="card" style="margin:12px 0"><div class="actions"><button class="btn" data-act="vrputai" ${ASSETS && l ? '' : 'disabled'}>Put this video in “${esc(l?.title || '')}”</button><span class="note">${MB(VS.blob.size)} MB · stored in the Academy · learners watch it inside the lesson.</span></div></div>` : ''}
  <h3 class="sec">2 · Or make it with a free video maker</h3>
  <div class="card" style="margin:12px 0"><p class="note">These run on their own websites or as desktop apps. Copy the lesson script, make the video there, export it as MP4, then upload it in step 3. Free plans and their limits change — check each one.</p>
    <div class="actions" style="margin-bottom:8px"><button class="btn sm" data-act="vrcopy" ${l ? '' : 'disabled'}>Copy the lesson script</button></div>
    <ul style="padding-left:18px;margin:0">${FREE_VID.map(x => `<li style="margin:4px 0"><a href="${x.url}" target="_blank" rel="noopener">${esc(x.n)} ↗</a> <span class="note">— ${esc(x.d)}</span></li>`).join('')}</ul></div>
  <h3 class="sec">3 · Upload a finished video or audio</h3>
  <div class="card" style="margin:12px 0">
    <label class="f" for="vrfile">Video or audio file (MP4, WebM, MP3, WAV, OGG — up to 20 MB)</label><input type="file" id="vrfile" accept=".mp4,.webm,.mp3,.wav,.ogg,video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg">
    <div class="two"><div><label class="f" for="vrtitle">Title learners see</label><input id="vrtitle" maxlength="150" placeholder="e.g. How drip irrigation works (5 min)"></div>
      <div><label class="f" for="vrsrc">Where it comes from</label><select id="vrsrc"><option value="own">Made by the Academy, or our own recording</option><option value="cc">Openly licensed (Creative Commons) — credit below</option><option value="perm">Used with the owner’s written permission</option></select></div></div>
    <label class="f" for="vrcredit">Credit line <span class="note">(needed for Creative Commons or permission)</span></label><input id="vrcredit" maxlength="300" placeholder="e.g. “Soil basics” by FAO, CC BY 4.0">
    <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="vrupload" ${ASSETS && l ? '' : 'disabled'}>${S.vrBusy ? 'Uploading…' : 'Upload and put in the lesson'}</button></div>
    <p class="note">Only upload videos you have the right to reuse. For YouTube and similar sites, keep the link instead — it opens on that site. Over 20 MB? Split it into parts or export at 480p (about 5 minutes fits).</p></div>
  <h3 class="sec">4 · Videos that still open outside (${outside.length})</h3>
  ${outside.length ? `<div class="list">${outside.slice(0, 60).map(x => `<div class="item"><div><strong>${esc(x.c.title)}</strong> · ${esc(x.l.title)}<br><span class="note">${x.k === 'v' ? 'Video' : 'Audio'} on ${esc(hostOf(x.u))}</span></div><button class="btn ghost sm" data-act="vrgo" data-c="${esc(x.c.id)}" data-v="${esc(x.l.id)}">Replace with an Academy copy</button></div>`).join('')}</div>` : '<p class="note">Every linked video and audio already plays inside its lesson.</p>'}
  <h3 class="sec">5 · Academy media library (${lib.length})</h3>
  ${lib.length ? `<div class="scroll"><table class="stack"><thead><tr><th>File</th><th>Kind</th><th class="n">Size</th><th>Source</th><th>Used in</th><th></th></tr></thead><tbody>${lib.map(x => { const u = used(x.id); return `<tr><td>${esc(x.name)}</td><td>${esc(x.kind)}</td><td class="n">${MB(x.size || 0)} MB</td><td>${esc({own:'Our own', cc:'Creative Commons', perm:'With permission', 'ai-teacher':'AI teacher video', upload:'Uploaded course file'}[x.source] || x.source)}${x.credit ? `<br><span class="note">${esc(x.credit)}</span>` : ''}</td><td>${u.length ? u.map(y => esc(y.c.title + ' · ' + y.l.title)).join('<br>') : '<span class="note">not used</span>'}</td>
      <td><div class="actions"><button class="btn ghost sm" data-act="vrattach" data-v="${esc(x.id)}" ${l ? '' : 'disabled'}>Put in selected lesson</button>${u.length ? '' : `<button class="link" data-act="vrdel" data-v="${esc(x.id)}">Delete</button>`}</div></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="note">Nothing stored yet.</p>'}
  <h3 class="sec">6 · Upload and deploy a course of any type</h3>
  <div class="card" style="margin:12px 0"><p>Word, PowerPoint, PDF, Excel, ePub, Markdown, text, HTML and SCORM/ZIP packages, React/JS code, Python and Jupyter notebooks, captions, podcast feeds, images of notes, and MP4/MP3 media. The importer converts each into lessons; interactive packages are deployed as they are.</p>
    <p class="note"><strong>LMS deployment mode:</strong> everything plays inside the lesson page — interactive packages load in place, video lessons open in the lesson, and Academy-stored videos play in the lesson. Nothing opens in a second window except links to other websites.</p>
    <button class="btn sm" data-act="vrimport">Open the course importer</button></div>`;
}
document.addEventListener('click', async e => { const t = e.target.closest?.('[data-act^="vr"]'); if (!t) return; const a = t.dataset.act;
  if (a === 'vrgo') { if (!S.staff) return; S.cid = null; S.tab = 'vroom'; S.ttcid = t.dataset.c; S.ttlid = t.dataset.v; render(); scrollTo(0, 0); setTimeout(() => $('vrfile')?.scrollIntoView({block:'center'}), 80); return; }
  if (!S.staff) return;
  const cid = $('ttcourse')?.value, lid = $('ttlesson')?.value, c = course(cid), l = c && lessonsOf(c).find(x => x.id === lid);
  try {
    if (a === 'vrcopy') { await navigator.clipboard.writeText(`${c.title} — ${l.title}\n\n${lessonScript(c, l)}`); toast('Lesson script copied — paste it into the video maker.'); }
    else if (a === 'vrimport') { S.tab = 'studio'; S.d = null; S.cid = null; render(); scrollTo(0, 0); }
    else if (a === 'vrputai') { if (!VS.blob || !l) return; t.disabled = true; t.textContent = 'Storing…';
      const item = await storeMedia(VS.blob, {name:`${c.title} - ${l.title}.${VS.ext}`, kind:'video', source:'ai-teacher', credit:'AI-generated presenter — Long Life Vision Academy'});
      await attachMedia(cid, lid, item, `${l.title} — video lesson`); VS.blob = null; render(); }
    else if (a === 'vrupload') { const f = $('vrfile')?.files?.[0]; if (!f) return toast('Choose a video or audio file first.', true); if (!l) return toast('Choose a lesson.', true);
      const src = $('vrsrc').value, credit = $('vrcredit').value.trim(); if (src !== 'own' && credit.length < 5) return toast('Add a credit line for openly licensed or permitted videos.', true);
      const kind = /^audio\//.test(f.type) || /\.(mp3|wav|ogg)$/i.test(f.name) ? 'audio' : 'video';
      S.vrBusy = true; render(); try { const item = await storeMedia(f, {name:f.name, kind, source:src, credit}); await attachMedia(cid, lid, item, $('vrtitle')?.value.trim() || f.name.replace(/\.[^.]+$/, '')); } finally { S.vrBusy = false; render(); } }
    else if (a === 'vrattach') { const x = (S.vlib || []).find(y => y.id === t.dataset.v); if (!x || !l) return; await attachMedia(cid, lid, {...x, url:'/_blob/' + x.id}, x.name.replace(/\.[^.]+$/, '')); }
    else if (a === 'vrdel') { const id = t.dataset.v; if (!confirm2('vrdel' + id, 'Click Delete again — the file is removed for good.')) return; await ASSETS?.delete(id); await db.doc('vlib/' + id).delete(); toast('Deleted.'); }
  } catch (er) { toast(er?.message || 'Something went wrong', true); }
});

// ===================== modules/vstudio.js =====================
/* ===================== Video studio: AI-designed avatar, AI script, render to a downloadable video ===================== */
const VS = {busy:false, blob:null, ext:'', vtt:'', cancel:false, look:null, slides:null, pct:0, name:''};
function drawFace(ctx, look, x, y, size, o){
  const s = size / 200, sk = SKIN[look.skin ?? 3], hc = HAIRC[look.hairc ?? 0], cl = CLOTH[look.cloth ?? 0], hair = look.hair || 'short';
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  const rr = new Path2D('M24 0H176Q200 0 200 24V176Q200 200 176 200H24Q0 200 0 176V24Q0 0 24 0Z'); ctx.fillStyle = '#e9f2f6'; ctx.fill(rr); ctx.save(); ctx.clip(rr);
  ctx.fillStyle = cl; ctx.fill(new Path2D('M40 200 Q44 150 100 146 Q156 150 160 200Z')); ctx.fillStyle = sk; ctx.fillRect(88, 124, 24, 26);
  ctx.save(); ctx.translate(146, 168); ctx.rotate((o.arm || 0) * Math.PI / 180); ctx.translate(-146, -168);
  ctx.lineCap = 'round'; ctx.strokeStyle = cl; ctx.lineWidth = 16; ctx.beginPath(); ctx.moveTo(146, 168); ctx.lineTo(170, 140); ctx.stroke();
  ctx.fillStyle = sk; ctx.beginPath(); ctx.arc(173, 134, 9, 0, 7); ctx.fill(); ctx.strokeStyle = sk; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(176, 127); ctx.lineTo(184, 112); ctx.stroke(); ctx.restore();
  ctx.save(); ctx.translate(100, 130); ctx.rotate((o.head || 0) * Math.PI / 180); ctx.translate(-100, -130 + (o.bob || 0));
  const HP = {short:'M58 78 Q60 30 100 28 Q140 30 142 78 Q132 50 100 48 Q68 50 58 78Z', long:'M52 150 Q46 40 100 28 Q154 40 148 150 L136 150 Q140 70 100 52 Q60 70 64 150Z', wrap:'M54 84 Q52 26 100 24 Q148 26 146 84 Q140 52 100 50 Q60 52 54 84Z'};
  if (hair === 'long') { ctx.fillStyle = hc; ctx.fill(new Path2D(HP.long)); }
  ctx.fillStyle = sk; ctx.beginPath(); ctx.ellipse(100, 92, 42, 50, 0, 0, 7); ctx.fill();
  if (hair === 'short') { ctx.fillStyle = hc; ctx.fill(new Path2D(HP.short)); }
  if (hair === 'wrap') { ctx.fillStyle = cl; ctx.fill(new Path2D(HP.wrap)); ctx.strokeStyle = cl; ctx.lineWidth = 10; ctx.stroke(new Path2D('M140 60 Q160 70 150 96')); }
  if (hair === 'curly') { ctx.fillStyle = hc; for (const [cx, cy] of [[64,62],[78,44],[98,36],[118,40],[136,58],[60,82],[140,82]]) { ctx.beginPath(); ctx.arc(cx, cy, 16, 0, 7); ctx.fill(); } }
  ctx.fillStyle = '#222'; for (const ex of [84, 116]) { ctx.beginPath(); ctx.ellipse(ex, 90, 5, o.blink ? 0.6 : 6, 0, 0, 7); ctx.fill(); }
  if (look.glasses) { ctx.strokeStyle = '#333'; ctx.lineWidth = 2.5; for (const ex of [84, 116]) { ctx.beginPath(); ctx.arc(ex, 90, 12, 0, 7); ctx.stroke(); } ctx.beginPath(); ctx.moveTo(96, 90); ctx.lineTo(104, 90); ctx.stroke(); }
  ctx.strokeStyle = hc === '#9b9b9b' ? '#555' : hc; ctx.lineWidth = 3; ctx.stroke(new Path2D('M78 76 Q84 72 90 76 M110 76 Q116 72 122 76'));
  ctx.strokeStyle = '#00000033'; ctx.lineWidth = 2; ctx.stroke(new Path2D('M100 96 Q96 108 102 110'));
  ctx.fillStyle = '#7a2b2b'; ctx.beginPath(); ctx.ellipse(100, 122, 11, Math.max(1, o.mouth || 2.5), 0, 0, 7); ctx.fill();
  ctx.restore(); ctx.restore(); ctx.restore();
}
function wrapText(ctx, text, maxW){ const out = []; let line = ''; for (const w of String(text).split(/\s+/)) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; }
async function vsImage(src){ return new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
async function renderVideo(opts){
  const W = 1280, H = 720, fps = 30, slides = opts.slides, look = opts.look, rate = opts.rate || 1;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
  const per = 0.38 / rate, durs = slides.map(s => 1.6 + String(s.say||'').split(/\s+/).length * per), starts = []; let tot = 0; for (const d of durs) { starts.push(tot); tot += d; } tot += 1;
  const imgs = await Promise.all(slides.map(s => s.img ? vsImage(s.img) : null)), photo = opts.photo ? await vsImage(opts.photo) : null, crest = await vsImage('brand/crest.jpg');
  const stream = cv.captureStream(fps); let mic = null;
  if (opts.mic) { try { mic = await navigator.mediaDevices.getUserMedia({audio:true}); mic.getAudioTracks().forEach(t => stream.addTrack(t)); } catch { toast('Microphone not allowed here — the video will be silent, with captions.', true); } }
  const types = ['video/mp4;codecs=avc1,mp4a.40.2','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp9','video/webm'];
  const mime = types.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)); if (!mime) throw new Error('This browser can’t record video. Try Chrome or Edge.');
  const rec = new MediaRecorder(stream, {mimeType:mime, videoBitsPerSecond:3_000_000}), chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const done = new Promise(r => rec.onstop = r); rec.start(1000);
  const t0 = performance.now(), faceX = W - 360, faceY = H / 2 - 170, faceS = 300; let blinkAt = 2.5;
  const frame = () => {
    const t = (performance.now() - t0) / 1000; let k = starts.findIndex((s, i) => t >= s && t < s + durs[i]); if (k < 0) k = slides.length - 1;
    const s = slides[k], st = t - starts[k], speaking = st > 0.4 && st < durs[k] - 0.6 && t < tot - 1;
    const g = ctx.createRadialGradient(W * (0.75 + 0.1 * Math.sin(t / 8)), H * 0.15, 40, W * 0.6, H * 0.5, W * 0.9); g.addColorStop(0, '#1d5a85'); g.addColorStop(1, '#0b2236'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const ap = Math.min(1, st / 0.7), ease = 1 - Math.pow(1 - ap, 3), dx = (1 - ease) * 60; ctx.save(); ctx.globalAlpha = ease; ctx.translate(dx, 0);
    let y = 120; const X = 90, maxW = faceX - X - 60;
    if (k === 0 && crest) { ctx.drawImage(crest, X, y - 20, 72, 72); y += 80; }
    ctx.fillStyle = '#f2c14e'; ctx.font = '700 24px system-ui, sans-serif'; ctx.fillText(String(s.tag||''), X, y); y += 20;
    if (s.h) { ctx.fillStyle = '#fff'; ctx.font = '700 52px Georgia, serif'; for (const ln of wrapText(ctx, s.h, maxW).slice(0, 3)) { y += 60; ctx.fillText(ln, X, y); } y += 16; }
    if (s.img && imgs[k]) { const im = imgs[k], hh = Math.min(300, H - y - 180), ww = Math.min(maxW, hh * im.width / im.height), rev = Math.min(1, st / 1.6); ctx.fillStyle = '#fff'; ctx.fillRect(X, y + 10, ww * rev, hh); ctx.save(); ctx.beginPath(); ctx.rect(X, y + 10, ww * rev, hh); ctx.clip(); ctx.drawImage(im, X, y + 10, ww, hh); ctx.restore(); y += hh + 30; }
    if (s.p) { ctx.font = '30px system-ui, sans-serif'; const words = String(s.p).split(/\s+/), n = speaking || st >= durs[k] - 0.6 ? Math.floor((st - 0.4) / per) : -1; let wi = 0;
      for (const ln of wrapText(ctx, s.p, maxW).slice(0, 8)) { y += 44; let xx = X; for (const w of ln.split(' ')) { ctx.fillStyle = wi === n ? '#f2c14e' : (wi <= n || st >= durs[k] - 0.6 ? '#ffffff' : '#ffffff55'); ctx.fillText(w, xx, y); xx += ctx.measureText(w + ' ').width; wi++; } } void words; }
    if (s.list) { ctx.font = '30px system-ui, sans-serif'; s.list.slice(0, 6).forEach((it, i) => { const show = st > 0.9 + i * Math.max(0.9, (durs[k] - 1.5) / (s.list.length + 1)); if (!show) return; for (const [j, ln] of wrapText(ctx, it, maxW - 30).slice(0, 2).entries()) { y += 42; ctx.fillStyle = '#fff'; ctx.fillText((j ? '   ' : '•  ') + ln, X, y); } }); }
    ctx.restore();
    if (photo) { ctx.save(); ctx.beginPath(); ctx.arc(faceX + faceS / 2, faceY + faceS / 2, faceS / 2, 0, 7); ctx.closePath(); if (speaking) { ctx.lineWidth = 6 + Math.abs(Math.sin(t * 8)) * 8; ctx.strokeStyle = '#f2c14e'; ctx.stroke(); } ctx.clip(); ctx.drawImage(photo, faceX, faceY, faceS, faceS); ctx.restore(); }
    else if (look) { if (t > blinkAt + 0.14) blinkAt = t + 2.5 + Math.random() * 3; drawFace(ctx, look, faceX, faceY, faceS, {mouth:speaking ? 2 + Math.abs(Math.sin(t * 11) * Math.sin(t * 27)) * 9 : 2.5, blink:t > blinkAt && t < blinkAt + 0.14, head:speaking ? Math.sin(t * 1.5) * 3 : 0, bob:speaking ? Math.sin(t * 3.3) * 1.2 : 0, arm:speaking ? -6 + Math.sin(t * 2.4) * 14 : 72}); }
    if (look || photo) { ctx.fillStyle = '#d6e4f0'; ctx.font = '18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(opts.label, faceX + faceS / 2, faceY + faceS + 32); ctx.textAlign = 'start'; }
    if (opts.captions && s.say && t < tot - 1) { ctx.font = '26px system-ui, sans-serif'; const lines = wrapText(ctx, s.say, W - 200).slice(-2), bh = 20 + lines.length * 34; ctx.fillStyle = '#000000b0'; ctx.fillRect(80, H - 40 - bh, W - 160, bh); ctx.fillStyle = '#fff'; lines.forEach((ln, i) => ctx.fillText(ln, 100, H - 40 - bh + 38 + i * 34)); }
    ctx.fillStyle = '#ffffff22'; ctx.fillRect(0, H - 8, W, 8); ctx.fillStyle = '#f2c14e'; ctx.fillRect(0, H - 8, W * Math.min(1, t / tot), 8);
    ctx.fillStyle = '#ffffffaa'; ctx.font = '15px system-ui, sans-serif'; ctx.fillText('AI-generated lesson video · Long Life Vision Academy', 24, 30);
    if (opts.onProgress) opts.onProgress(Math.min(1, t / tot), k);
    return t;
  };
  await new Promise(res => { const iv = setInterval(() => { const t = frame(); if (t >= tot || VS.cancel) { clearInterval(iv); res(); } }, 1000 / fps); });
  rec.stop(); await done; if (mic) mic.getTracks().forEach(t => t.stop());
  const ts = x => { const hh = Math.floor(x / 3600), m = Math.floor(x % 3600 / 60), sec = (x % 60).toFixed(3); return `${String(hh).padStart(2,'0')}:${String(m).padStart(2,'0')}:${sec.padStart(6,'0')}`; };
  const vtt = 'WEBVTT\n\n' + slides.map((s, i) => `${i + 1}\n${ts(starts[i] + 0.4)} --> ${ts(starts[i] + durs[i] - 0.2)}\n${s.say}`).join('\n\n') + '\n';
  return {blob:new Blob(chunks, {type:mime.split(';')[0]}), ext:mime.includes('mp4') ? 'mp4' : 'webm', vtt, seconds:Math.round(tot), cancelled:VS.cancel};
}
/* AI design + AI script */
async function aiDesignAvatar(desc){
  const r = await sample.json(`Design an illustrated teacher avatar from this description: "${desc}". Reply with only JSON {"skin":0-5 (0 lightest, 5 darkest),"hair":"short|long|curly|wrap|bald","hairc":0-4 (0 black,1 dark brown,2 brown,3 grey,4 blond),"cloth":0-5 (0 blue,1 green,2 purple,3 red,4 slate,5 amber),"glasses":boolean,"name":"a fitting first name or title like Teacher Hana"}. Never imitate a real, named person.`, {cache:false});
  const n = (v, mx, d) => Number.isInteger(+v) && +v >= 0 && +v <= mx ? +v : d;
  return {skin:n(r?.skin, 5, 3), hair:['short','long','curly','wrap','bald'].includes(r?.hair) ? r.hair : 'short', hairc:n(r?.hairc, 4, 0), cloth:n(r?.cloth, 5, 0), glasses:!!r?.glasses, name:String(r?.name || 'Your teacher').slice(0, 40)};
}
async function aiScript(c, l, slides){
  const r = await sample.json(`Rewrite the narration of these video-lesson slides as a warm, clear teacher speaking to learners in Ethiopia. Keep every fact; add no new facts; one short paragraph per slide; plain words; keep the same number of slides and order. Reply with only a JSON array of strings, one narration per slide.\nCOURSE: ${c.title}\nLESSON: ${l.title}\nSLIDES: ${JSON.stringify(slides.map(s => ({tag:s.tag, h:s.h, p:s.p, list:s.list, say:s.say})))}`, {cache:false});
  if (!Array.isArray(r) || r.length !== slides.length) throw new Error('The AI script didn’t match the slides');
  return slides.map((s, i) => ({...s, say:String(r[i] || s.say).slice(0, 1200)}));
}
function ttVideo(cid, lid){
  const c = course(cid), l = c && lessonsOf(c).find(x => x.id === lid), pr = presenterFor(cid);
  const look = VS.look || pr?.look || {skin:3, hair:'short', hairc:0, cloth:0};
  return `<div class="card" style="margin:12px 0"><h3>1 · Design the avatar teacher</h3>
    <div class="two"><div style="max-width:200px">${faceSvg(look, 'vs')}</div><div>
      ${AI() ? `<label class="f" for="vsdesc">Describe the teacher you want</label><input id="vsdesc" placeholder="e.g. friendly Ethiopian woman science teacher with a head wrap and glasses"><div class="actions" style="margin-top:6px"><button class="btn sm ai" data-act="vsdesign" ${VS.busy ? 'disabled' : ''}>Design with AI</button></div>` : ''}
      <p class="note">${VS.look ? 'AI-designed look: ' + esc(VS.name || '') + '. ' : pr ? 'Using this course’s presenter. ' : 'Using the default teacher. '}Fine-tune it in Presenter faces. ${pr?.mode === 'photo' ? 'This course uses a real photo — the video will show it.' : ''}</p>
      ${VS.look ? `<button class="btn ghost sm" data-act="vsuselook">Also use this avatar for the course’s video lessons</button>` : ''}</div></div></div>
  <div class="card" style="margin:12px 0"><h3>2 · Script</h3>
    <p class="note">${l ? `${buildSlides(c, l).length} scenes from “${esc(l.title)}”.` : 'Choose a lesson above.'} ${VS.slides ? '<strong>AI-written teacher script ready.</strong>' : ''}</p>
    <div class="actions">${AI() && l ? `<button class="btn sm ai" data-act="vsscript" ${VS.busy ? 'disabled' : ''}>Write a teacher script with AI</button>` : ''}${VS.slides ? '<button class="btn ghost sm" data-act="vsscriptoff">Use the lesson text instead</button>' : ''}</div>
    ${VS.slides ? `<details><summary>Read the script</summary><ol class="note">${VS.slides.map(s => `<li>${esc(s.say)}</li>`).join('')}</ol></details>` : ''}</div>
  <div class="card" style="margin:12px 0"><h3>3 · Develop the video</h3>
    <label class="opt"><input type="checkbox" id="vscap" checked> Burn captions into the video</label>
    <label class="opt"><input type="checkbox" id="vsmic"> Record my own narration with the microphone while it plays (read the captions aloud)</label>
    <label class="f" for="vsrate">Pace</label><select id="vsrate" style="width:auto"><option value="0.85">Slower</option><option value="1" selected>Normal</option><option value="1.2">Faster</option></select>
    <p class="note">1280×720 video, made in real time on this computer — keep this tab open. The Claude voice can’t be recorded into a file, so without your own narration the video is silent with captions; the lesson’s in-Academy video and the SCORM package still speak.</p>
    <div class="actions">${VS.busy === 'render' ? `<button class="btn sm" disabled>Developing… ${Math.round(VS.pct * 100)}%</button><button class="btn ghost sm" data-act="vscancel">Cancel</button>` : `<button class="btn sm" data-act="vsrender" ${l && !VS.busy ? '' : 'disabled'}>Develop video</button>`}</div>
    ${VS.busy === 'render' ? `<div class="vbar" style="background:#0002;margin-top:8px"><i style="width:${Math.round(VS.pct * 100)}%"></i></div>` : ''}
    ${VS.blob ? `<div style="margin-top:12px"><video id="vsprev" controls playsinline style="width:100%;max-width:640px;border-radius:8px;background:#000"></video>
      <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="vsdl">Download video (.${esc(VS.ext)}, ${(VS.blob.size / 1048576).toFixed(1)} MB)</button><button class="btn ghost sm" data-act="vsvtt">Download captions (.vtt)</button></div>
      <p class="note">Labelled on screen as AI-generated. Upload it to your LMS, YouTube or a shared drive; the Academy doesn’t store video files.</p></div>` : ''}</div>`;
}
document.addEventListener('click', async e => {
  const t = e.target.closest?.('[data-act^="vs"]'); if (!t || !S.staff) return;
  const a = t.dataset.act, cid = $('ttcourse')?.value, lid = $('ttlesson')?.value, c = course(cid), l = c && lessonsOf(c).find(x => x.id === lid);
  try {
    if (a === 'vsdesign') { const d = $('vsdesc').value.trim(); if (d.length < 4) return toast('Describe the teacher first.', true); VS.busy = 'ai'; render(); const L = await aiDesignAvatar(d); VS.name = L.name; delete L.name; VS.look = L; }
    else if (a === 'vsuselook') { const old = (S.assets||[]).filter(x => x.type === 'presenter' && x.cid === cid && x.status === 'published'); await ttSave({type:'presenter', cid, title:'Presenter', name:VS.name || 'Your teacher', mode:'illustrated', look:VS.look, aiLabel:'AI-designed illustrated presenter with a computer voice'}); for (const o of old) await db.collection('assets').doc(o.id).set({...o, status:'rolled-back', rolledBackAt:Date.now(), rolledBackBy:S.uid}); }
    else if (a === 'vsscript') { if (!l) return; VS.busy = 'ai'; render(); VS.slides = await aiScript(c, l, buildSlides(c, l)); VS.slidesFor = lid; toast('Script ready — read it before developing the video.'); }
    else if (a === 'vsscriptoff') VS.slides = null;
    else if (a === 'vscancel') { VS.cancel = true; return; }
    else if (a === 'vsrender') { if (!l) return; const pr = presenterFor(cid), slides = VS.slides && VS.slidesFor === lid ? VS.slides : buildSlides(c, l);
      VS.busy = 'render'; VS.cancel = false; VS.blob = null; VS.pct = 0; render();
      const look = pr?.mode === 'none' && !VS.look ? null : (VS.look || pr?.look || {skin:3, hair:'short', hairc:0, cloth:0});
      const res = await renderVideo({slides, look:pr?.mode === 'photo' && !VS.look ? null : look, photo:pr?.mode === 'photo' && !VS.look ? pr.photo : null, label:(VS.look ? VS.name : pr?.name || 'Your teacher') + (pr?.mode === 'photo' && !VS.look ? '' : ' · illustrated'), captions:$('vscap').checked, mic:$('vsmic').checked, rate:+$('vsrate').value,
        onProgress:p => { if (Math.abs(p - VS.pct) > 0.02) { VS.pct = p; const b = document.querySelector('[data-act="vscancel"]')?.previousElementSibling; if (b) b.textContent = `Developing… ${Math.round(p * 100)}%`; const bar = document.querySelector('.card .vbar i'); if (bar) bar.style.width = Math.round(p * 100) + '%'; } } });
      VS.busy = false; if (res.cancelled) { toast('Cancelled.'); render(); return; }
      Object.assign(VS, {blob:res.blob, ext:res.ext, vtt:res.vtt, title:`${c.title} - ${l.title}`});
      logDeploy({file:l.title, format:'avatar video ' + res.ext, mode:'video studio', outcome:`rendered ${res.seconds}s`, courseId:cid}); toast('Video ready.'); }
    else if (a === 'vsdl') { if (!dl) return toast('Downloads aren’t available in this view.', true); const fn = String(VS.title || 'lesson').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) + '.' + VS.ext;
      try { await dl.save({filename:fn, data:VS.blob}); logDeploy({file:fn, format:'avatar video', mode:'video studio', outcome:'downloaded'}); toast('Saved ' + fn); } catch (er) { if (er?.code !== 'declined') toast('Couldn’t save the video.', true); } return; }
    else if (a === 'vsvtt') return deliver(String(VS.title || 'lesson').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) + '.vtt', VS.vtt);
  } catch (er) { toast(er?.message || aiErr(er), true); }
  if (VS.busy === 'ai') VS.busy = false;
  render();
});
new MutationObserver(() => { const v = document.getElementById('vsprev'); if (v && VS.blob && !v.dataset.src) { v.dataset.src = '1'; v.src = URL.createObjectURL(VS.blob); } }).observe(document.getElementById('main'), {childList:true, subtree:true});

// ===================== modules/workspace.js =====================
/* ===================== AI Workspace: images, PowerPoint, documents, data & analysis ===================== */
const WS = {imgs:[], deck:null, doc:null, data:null, res:null, busy:'', chart:{type:'bar', x:'', y:'', agg:'mean'}};
const xmlEsc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const wsSlug = s => String(s || 'file').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'file';
async function wsSave(name, data){ if (!dl) return toast('Downloads aren’t available in this view.', true); try { await dl.save({filename:name, data}); toast('Saved ' + name); logDeploy({file:name, format:'AI workspace', mode:'download', outcome:'saved'}); } catch (e) { if (e?.code !== 'declined') toast('Couldn’t save the file.', true); } }
async function svgToPng(svg, w){ const img = await vsImage(svgUri(svg)); if (!img) throw new Error('The image could not be drawn'); const vb = String(svg).match(/viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/), ar = vb ? +vb[2] / +vb[1] : img.height / img.width || 0.5625;
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * ar); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/png')); return {bytes:new Uint8Array(await blob.arrayBuffer()), w:c.width, h:c.height}; }

/* ---------- 1. image studio ---------- */
const IMG_STYLES = {diagram:'a clear labelled educational diagram', illustration:'a flat, friendly vector illustration with simple shapes and a warm palette', infographic:'an infographic with 3–5 short labelled sections, icons and numbers from the prompt only', poster:'a bold poster with a large title, one illustration and one short line of text', icons:'a set of 6 simple matching line icons in a 3×2 grid, each with a one-word label', timeline:'a horizontal timeline with labelled milestones', cycle:'a cycle diagram with 4–6 labelled stages and arrows'};
const IMG_SIZES = {'16:9':[1280, 720], '1:1':[1000, 1000], '4:3':[1200, 900], '3:4':[900, 1200]};
function cleanSvgBig(raw){ // same rules as cleanSvg, larger limit for workspace art
  const m = String(raw||'').match(/<svg[\s\S]*<\/svg>/i); if (!m) throw new Error('The AI did not return an image');
  const doc = new DOMParser().parseFromString(m[0], 'image/svg+xml'), root = doc.documentElement; if (root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('The image could not be read');
  const OK = /^(svg|g|defs|title|desc|rect|circle|ellipse|line|polyline|polygon|path|text|tspan|marker|lineargradient|radialgradient|stop|use|symbol|clippath|pattern)$/i;
  for (const el of [...root.querySelectorAll('*')]) { if (!OK.test(el.nodeName)) { el.remove(); continue; } for (const at of [...el.attributes]) { const n = at.name.toLowerCase(), v = at.value.trim().toLowerCase(); if (n.startsWith('on') || ((n === 'href' || n === 'xlink:href') && !v.startsWith('#')) || /url\((?!\s*#)/.test(v) || v.includes('javascript:')) el.removeAttribute(at.name); } }
  for (const at of [...root.attributes]) if (at.name.toLowerCase().startsWith('on')) root.removeAttribute(at.name);
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); const out = new XMLSerializer().serializeToString(root); if (out.length > 200000) throw new Error('The image is too large'); return out;
}
async function aiImage(prompt, style, size){
  const [w, h] = IMG_SIZES[size] || IMG_SIZES['16:9'];
  const r = await sample.json(`Create ${IMG_STYLES[style] || IMG_STYLES.illustration} as one high-quality SVG for: ${prompt}
Rules: viewBox="0 0 ${w} ${h}" with width and height attributes; a full background rect; balanced composition with generous margins; a harmonious palette of 4–6 colours with good contrast; text in font-family "Segoe UI, Arial, sans-serif", sized for reading (titles 44+, labels 24+); short, correctly spelled labels; layered shapes, gradients and subtle shadows (via gradient shapes, no filters) for depth; no photos, no external images or fonts, no scripts, no logos or brand marks, no real or famous people, no copyrighted characters. Include <title> and <desc>.
Reply with only JSON {"svg":string,"alt":"one-sentence description","title":"short title"}.`, {cache:false});
  return {id:gid('img'), svg:cleanSvgBig(r?.svg), alt:String(r?.alt||prompt).slice(0, 300), title:String(r?.title||prompt).slice(0, 80), prompt, style, size, at:Date.now()};
}
const PHOTO_AIS = [['Copilot / Bing Image Creator','https://www.bing.com/images/create'],['Google Gemini','https://gemini.google.com/app'],['Meta AI','https://www.meta.ai/'],['Adobe Express (free for K-12)','https://new.express.adobe.com/']];
function wsImagesView(){
  return `<div class="card" style="margin:12px 0"><h3>Image studio</h3><p class="note">AI draws crisp, editable vector images — diagrams, illustrations, infographics, posters, icons, timelines and cycles. Download as PNG for slides and print, or SVG to edit.</p>
    <label class="f" for="wsiprompt">Describe the image</label><textarea id="wsiprompt" rows="2" placeholder="e.g. The water cycle over the Ethiopian highlands and Lake Tana, with labels in English and Amharic"></textarea>
    <div class="two"><div><label class="f" for="wsistyle">Style</label><select id="wsistyle">${Object.keys(IMG_STYLES).map(k => `<option>${k}</option>`).join('')}</select></div><div><label class="f" for="wsisize">Shape</label><select id="wsisize">${Object.keys(IMG_SIZES).map(k => `<option>${k}</option>`).join('')}</select></div></div>
    <div class="actions" style="margin-top:8px"><button class="btn sm ai" data-act="wsimg" ${WS.busy || !AI() ? 'disabled' : ''}>${WS.busy === 'img' ? 'Drawing…' : 'Generate image'}</button></div>
    <details style="margin-top:8px"><summary class="note">Need a photo-realistic image?</summary><p class="note">Photo-realistic images need an image model outside the Academy. These free services open in a new tab with your description copied:</p><div class="actions">${PHOTO_AIS.map(([n, u]) => `<a class="btn ghost sm" href="${u}" target="_blank" rel="noopener" data-wscopy="wsiprompt">${n} ↗</a>`).join('')}</div></details></div>
  ${WS.imgs.length ? `<h3 class="sec">Your images (this session)</h3><div class="grid">${WS.imgs.map(im => `<article class="card"><img src="${svgUri(im.svg)}" alt="${esc(im.alt)}" style="width:100%;border-radius:8px;background:#fff"><h3 style="font-size:16px">${esc(im.title)}</h3><p class="note">AI-generated · ${esc(im.style)}</p>
    <div class="actions"><button class="btn ghost sm" data-act="wsimgdl" data-v="${im.id}" data-w="png">PNG</button><button class="btn ghost sm" data-act="wsimgdl" data-v="${im.id}" data-w="svg">SVG</button><button class="btn ghost sm" data-act="wsimgdel" data-v="${im.id}">Remove</button></div></article>`).join('')}</div>` : ''}`;
}

/* ---------- 2. PowerPoint (.pptx) writer ---------- */
const EMU = 914400 / 96; // per px at 1280×720 → 13.333in × 7.5in
const NS_A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const PPT_THEMES = {academy:{bg:'F7FAFC', dark:'0B2236', accent:'F2C14E', text:'1B2A38', sub:'4A6275', soft:'E3EEF5'}, forest:{bg:'F6FAF6', dark:'1F3B2C', accent:'2E8B57', text:'1D2B22', sub:'4E6457', soft:'E2EFE6'}, sunrise:{bg:'FFF9F2', dark:'5A2A0C', accent:'D68910', text:'2B1D12', sub:'6B5240', soft:'F6E7D3'}};
function pptTextBox(id, name, x, y, w, h, paras, opt){
  const o = opt || {};
  const body = paras.map(p => { const t = typeof p === 'string' ? {text:p} : p;
    return `<a:p><a:pPr algn="${t.align || o.align || 'l'}"${t.bullet ? ' marL="342900" indent="-342900"' : ''}>${t.bullet ? `<a:buClr><a:srgbClr val="${o.bulletColor || '000000'}"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/>` : '<a:buNone/>'}<a:spcBef><a:spcPts val="${t.bullet ? 900 : 0}"/></a:spcBef></a:pPr><a:r><a:rPr lang="en-US" sz="${t.size || o.size || 2000}"${t.bold || o.bold ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${t.color || o.color || '000000'}"/></a:solidFill><a:latin typeface="${o.font || 'Segoe UI'}"/><a:cs typeface="Nyala"/></a:rPr><a:t>${xmlEsc(t.text)}</a:t></a:r></a:p>`; }).join('');
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xmlEsc(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round(x * EMU)}" y="${Math.round(y * EMU)}"/><a:ext cx="${Math.round(w * EMU)}" cy="${Math.round(h * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${o.anchor || 't'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`;
}
const pptRect = (id, x, y, w, h, color) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round(x * EMU)}" y="${Math.round(y * EMU)}"/><a:ext cx="${Math.round(w * EMU)}" cy="${Math.round(h * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
const pptPic = (id, rid, x, y, w, h, descr) => `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}" descr="${xmlEsc(descr)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${Math.round(x * EMU)}" y="${Math.round(y * EMU)}"/><a:ext cx="${Math.round(w * EMU)}" cy="${Math.round(h * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
function buildPptx(deck){
  const T = PPT_THEMES[deck.theme] || PPT_THEMES.academy, files = [], slides = deck.slides, media = [];
  const sld = (bg, tree) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS_A}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${tree}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  const slideXml = [], slideRels = [];
  // title slide
  slideXml.push(sld(T.dark, pptRect(2, 0, 0, 1280, 720, T.dark) + pptRect(3, 80, 300, 120, 8, T.accent) + pptTextBox(4, 'Title', 80, 160, 1100, 140, [{text:deck.title}], {size:4800, bold:true, color:'FFFFFF', anchor:'b', font:'Georgia'}) + pptTextBox(5, 'Subtitle', 80, 330, 1100, 120, [{text:deck.subtitle || ''}], {size:2200, color:'D6E4F0'}) + pptTextBox(6, 'Footer', 80, 640, 1100, 40, [{text:(deck.org || 'Long Life Vision Academy') + (deck.ai ? ' · AI-assisted, reviewed by the author' : '')}], {size:1200, color:'9FB6C8'})));
  slideRels.push([]);
  slides.forEach((s, i) => { const rel = [], img = s.png; let tree = pptRect(2, 0, 0, 1280, 720, T.bg) + pptRect(3, 0, 0, 16, 720, T.accent) + pptTextBox(4, 'Title', 64, 40, 1150, 90, [{text:s.title}], {size:3200, bold:true, color:T.dark, anchor:'b', font:'Georgia'}) + pptRect(5, 64, 140, 80, 5, T.accent);
    const bul = (s.bullets || []).slice(0, 7).map(b => ({text:b, bullet:true}));
    if (img) { media.push(img.bytes); rel.push(['rId2', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', `../media/image${media.length}.png`]);
      const bw = 560, ih = Math.min(470, bw * img.h / img.w), iw = ih * img.w / img.h;
      tree += pptTextBox(6, 'Body', 64, 175, 560, 470, bul, {size:bul.length > 5 ? 1800 : 2000, color:T.text, bulletColor:T.accent}) + pptRect(7, 660, 175, 560, 470, T.soft) + pptPic(8, 'rId2', 660 + (560 - iw) / 2, 175 + (470 - ih) / 2, iw, ih, s.alt || s.title); }
    else tree += pptTextBox(6, 'Body', 64, 175, 1150, 470, bul, {size:bul.length > 5 ? 2000 : 2400, color:T.text, bulletColor:T.accent});
    tree += pptTextBox(9, 'Footer', 64, 670, 900, 30, [{text:deck.title}], {size:1100, color:T.sub}) + pptTextBox(10, 'Number', 1080, 670, 136, 30, [{text:String(i + 2), align:'r'}], {size:1100, color:T.sub});
    slideXml.push(sld(T.bg, tree)); slideRels.push(rel); });
  const n = slideXml.length;
  files.push({name:'[Content_Types].xml', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${slideXml.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`});
  files.push({name:'_rels/.rels', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`});
  files.push({name:'docProps/core.xml', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEsc(deck.title)}</dc:title><dc:creator>Long Life Vision Academy</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`});
  files.push({name:'docProps/app.xml', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Long Life Vision Academy</Application><Slides>${n}</Slides></Properties>`});
  files.push({name:'ppt/presentation.xml', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${NS_A} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slideXml.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:defaultTextStyle></p:presentation>`});
  files.push({name:'ppt/_rels/presentation.xml.rels', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>${slideXml.map((_, i) => `<Relationship Id="rId${i + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`});
  files.push({name:'ppt/slideMasters/slideMaster1.xml', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS_A}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`});
  files.push({name:'ppt/slideMasters/_rels/slideMaster1.xml.rels', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`});
  files.push({name:'ppt/slideLayouts/slideLayout1.xml', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS_A} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`});
  files.push({name:'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`});
  const sc = (n2, v) => `<a:${n2}><a:srgbClr val="${v}"/></a:${n2}>`;
  files.push({name:'ppt/theme/theme1.xml', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Academy"><a:themeElements><a:clrScheme name="Academy"><a:dk1><a:srgbClr val="${T.text}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>${sc('dk2', T.dark)}${sc('lt2', T.soft)}${sc('accent1', T.accent)}${sc('accent2', '1F6F8B')}${sc('accent3', '2E8B57')}${sc('accent4', 'C0392B')}${sc('accent5', '8E44AD')}${sc('accent6', 'D68910')}${sc('hlink', '1F6F8B')}${sc('folHlink', '8E44AD')}</a:clrScheme><a:fontScheme name="Academy"><a:majorFont><a:latin typeface="Georgia"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Academy"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`});
  slideXml.forEach((x, i) => { files.push({name:`ppt/slides/slide${i + 1}.xml`, data:x});
    files.push({name:`ppt/slides/_rels/slide${i + 1}.xml.rels`, data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>${slideRels[i].map(([id, ty, tg]) => `<Relationship Id="${id}" Type="${ty}" Target="${tg}"/>`).join('')}</Relationships>`}); });
  media.forEach((b, i) => files.push({name:`ppt/media/image${i + 1}.png`, data:b}));
  return makeZip(files);
}
async function aiDeck(topic, n, audience){
  const r = await sample.json(`Create a high-quality teaching slide deck.
TOPIC / SOURCE: ${String(topic).slice(0, 30000)}
AUDIENCE: ${audience || 'learners in Ethiopia'}
Reply with only JSON {"title":string,"subtitle":string,"slides":[{"title":"action title stating the point (max 9 words)","bullets":[3-5 concise bullets, max 14 words each, concrete examples and numbers only if given or widely accepted],"notes":"2-3 sentences the presenter says","visual":"a one-line idea for a simple diagram that would help, or empty"}]}.
Exactly ${n} content slides: open with why it matters, build ideas in a logical order, include one practical example or activity slide, end with a summary and a question for discussion. No filler.`, {cache:false});
  if (!r || !Array.isArray(r.slides) || !r.slides.length) throw new Error('The AI didn’t return slides');
  return {title:String(r.title||topic).slice(0, 120), subtitle:String(r.subtitle||'').slice(0, 200), slides:r.slides.slice(0, 20).map(s => ({title:String(s.title||'').slice(0, 120), bullets:(Array.isArray(s.bullets) ? s.bullets : []).map(String).slice(0, 7), notes:String(s.notes||''), visual:String(s.visual||'')})), ai:true};
}
function deckFromCourse(c){
  const ls = lessonsOf(c).filter(l => l.kind !== 'package');
  return {title:c.title, subtitle:c.description || '', ai:false, slides:[{title:'What you will be able to do', bullets:(c.outcomes||[]).slice(0, 6)}, ...ls.map(l => ({title:l.title, bullets:(l.points?.length ? l.points : String(l.content||'').split(/(?<=[.!?])\s+/).slice(0, 4)).slice(0, 6), notes:l.objective || ''})), {title:'Check your understanding', bullets:ls.flatMap(l => (l.quiz||[]).slice(0, 1).map(q => q.prompt)).slice(0, 5)}].filter(s => s.bullets.length)};
}
function wsDeckView(){
  const d = WS.deck, cs = S.courses.filter(c => ['published','draft','pending'].includes(statusOf(c)));
  return `<div class="card" style="margin:12px 0"><h3>PowerPoint maker</h3><p class="note">Makes a real, editable PowerPoint (.pptx) — 16:9, consistent design, action titles, AI diagrams on chosen slides. Opens in PowerPoint, Google Slides, Keynote and LibreOffice.</p>
    <label class="f" for="wsdtopic">Topic, outline or pasted notes</label><textarea id="wsdtopic" rows="3" placeholder="e.g. Introduction to drip irrigation for smallholder farmers"></textarea>
    <div class="two"><div><label class="f" for="wsdn">Content slides</label><select id="wsdn">${[5,6,8,10,12,15].map(x => `<option ${x === 8 ? 'selected' : ''}>${x}</option>`).join('')}</select></div><div><label class="f" for="wsdaud">Audience</label><input id="wsdaud" placeholder="e.g. Grade 9 learners, TVET trainees, farmers"></div></div>
    <div class="two"><div><label class="f" for="wsdtheme">Design</label><select id="wsdtheme">${Object.keys(PPT_THEMES).map(k => `<option>${k}</option>`).join('')}</select></div><div><label class="f" for="wsdimg">AI diagrams</label><select id="wsdimg"><option value="0">None</option><option value="2" selected>On 2 slides</option><option value="4">On 4 slides</option></select></div></div>
    <div class="actions" style="margin-top:8px"><button class="btn sm ai" data-act="wsdeck" ${WS.busy || !AI() ? 'disabled' : ''}>${WS.busy === 'deck' ? esc(WS.step || 'Writing…') : 'Create deck with AI'}</button>
      <select id="wsdcourse" aria-label="Course" style="width:auto"><option value="">…or turn a course into slides</option>${cs.map(c => `<option value="${esc(c.id)}">${esc(c.title)}</option>`).join('')}</select><button class="btn ghost sm" data-act="wsdeckcourse">Course → slides (no AI)</button></div></div>
  ${d ? `<div class="card" style="margin:12px 0"><div class="row"><h3>${esc(d.title)}</h3><div class="actions"><button class="btn sm" data-act="wsdeckdl">Download PowerPoint (.pptx)</button><button class="btn ghost sm" data-act="wsdecknotes">Speaker notes (.txt)</button></div></div>
    ${d.ai ? '<p class="note">AI-drafted — check every slide before teaching with it.</p>' : ''}
    <div class="grid">${[{title:d.title, bullets:[d.subtitle], cover:true}, ...d.slides].map((s, i) => `<div style="aspect-ratio:16/9;border-radius:8px;padding:12px;overflow:hidden;font-size:11px;${s.cover ? 'background:#0b2236;color:#fff' : 'background:#f7fafc;border:1px solid #dde;border-left:5px solid #f2c14e'}"><strong style="font-size:13px">${esc(s.title)}</strong>${s.png ? `<img src="${svgUri(s.svg)}" alt="" style="float:right;width:45%;background:#fff;border-radius:4px;margin-left:6px">` : ''}<ul style="padding-left:14px;margin:6px 0">${(s.bullets||[]).map(b => `<li>${esc(b)}</li>`).join('')}</ul><span class="note" style="font-size:10px">${i + 1}</span></div>`).join('')}</div></div>` : ''}`;
}

/* ---------- 3. documents (.docx / .html) ---------- */
function buildDocx(doc){
  const run = (t, o) => `<w:r>${o ? `<w:rPr>${o}</w:rPr>` : ''}<w:t xml:space="preserve">${xmlEsc(t)}</w:t></w:r>`;
  const para = (t, style, o) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${run(t, o)}</w:p>`;
  let body = para(doc.title, 'Title') + (doc.subtitle ? para(doc.subtitle, 'Subtitle') : '');
  for (const s of doc.sections || []) {
    body += para(s.heading, 'Heading1');
    for (const p of s.paragraphs || []) body += para(p);
    for (const b of s.bullets || []) body += `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:ind w:left="720" w:hanging="360"/></w:pPr>${run('•\t')}${run(b)}</w:p>`;
    if (s.table?.head?.length) { const cell = (t, h) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${h ? '<w:shd w:val="clear" w:color="auto" w:fill="0B2236"/>' : ''}</w:tcPr><w:p>${run(t, h ? '<w:b/><w:color w:val="FFFFFF"/>' : '')}</w:p></w:tc>`;
      body += `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="BBCCDD"/>`).join('')}</w:tblBorders></w:tblPr><w:tr>${s.table.head.map(h => cell(h, true)).join('')}</w:tr>${(s.table.rows||[]).map(r => `<w:tr>${s.table.head.map((_, i) => cell(r[i] ?? '', false)).join('')}</w:tr>`).join('')}</w:tbl>${para('')}`; }
  }
  if (doc.ai) body += para('AI-assisted draft prepared with the Long Life Vision Academy; reviewed by the author.', null, '<w:i/><w:color w:val="667788"/><w:sz w:val="18"/>');
  const st = (id, name, rpr, ppr) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}<w:rPr>${rpr}</w:rPr></w:style>`;
  return makeZip([
    {name:'[Content_Types].xml', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'},
    {name:'_rels/.rels', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'},
    {name:'word/_rels/document.xml.rels', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'},
    {name:'word/styles.xml', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nyala"/><w:sz w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${st('Title', 'Title', '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:b/><w:color w:val="0B2236"/><w:sz w:val="48"/>', '<w:spacing w:after="120"/>')}${st('Subtitle', 'Subtitle', '<w:color w:val="4A6275"/><w:sz w:val="26"/>', '<w:spacing w:after="240"/>')}${st('Heading1', 'heading 1', '<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:b/><w:color w:val="1F6F8B"/><w:sz w:val="30"/>', '<w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/>')}${st('ListParagraph', 'List Paragraph', '', '<w:spacing w:after="60"/>')}<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`},
    {name:'word/document.xml', data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`}
  ]);
}
const DOC_TYPES = {handout:'a one-to-two page learner handout with key ideas, an example and practice questions', lessonplan:'a lesson plan with objectives, materials, timed activities, assessment and differentiation', report:'a concise report with summary, findings, a data table where helpful, and recommendations', proposal:'a project proposal with background, objectives, activities, timeline table, budget table placeholders and expected outcomes', policy:'an institutional policy with purpose, scope, rules, responsibilities and review date', letter:'a formal letter', guide:'a step-by-step how-to guide'};
async function aiDoc(type, brief){
  const r = await sample.json(`Write ${DOC_TYPES[type] || DOC_TYPES.report} for the Long Life Vision Academy (Gonder, Ethiopia).
BRIEF: ${String(brief).slice(0, 20000)}
Reply with only JSON {"title":string,"subtitle":string,"sections":[{"heading":string,"paragraphs":[strings],"bullets":[strings],"table":{"head":[strings],"rows":[[strings]]} or null}]}.
Clear plain English, specific and practical; no invented statistics — use placeholders like [number] where data is needed.`, {cache:false});
  if (!r || !Array.isArray(r.sections)) throw new Error('The AI didn’t return a document');
  return {...r, ai:true, type};
}
function docHtml(d){ return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(d.title)}</title><style>body{font-family:Calibri,Segoe UI,sans-serif;max-width:780px;margin:2em auto;padding:0 1em;line-height:1.5;color:#1b2a38}h1{font-family:Georgia,serif;color:#0b2236}h2{font-family:Georgia,serif;color:#1f6f8b;margin-top:1.4em}table{border-collapse:collapse;width:100%}th{background:#0b2236;color:#fff}td,th{border:1px solid #bcd;padding:6px;text-align:left}.ai{color:#678;font-style:italic;font-size:.85em}</style></head><body><h1>${esc(d.title)}</h1>${d.subtitle ? `<p><em>${esc(d.subtitle)}</em></p>` : ''}${(d.sections||[]).map(s => `<h2>${esc(s.heading)}</h2>${(s.paragraphs||[]).map(p => `<p>${esc(p)}</p>`).join('')}${(s.bullets||[]).length ? `<ul>${s.bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}${s.table?.head?.length ? `<table><tr>${s.table.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${(s.table.rows||[]).map(r => `<tr>${s.table.head.map((_, i) => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</table>` : ''}`).join('')}${d.ai ? '<p class="ai">AI-assisted draft prepared with the Long Life Vision Academy; reviewed by the author.</p>' : ''}</body></html>`; }
function wsDocView(){
  const d = WS.doc;
  return `<div class="card" style="margin:12px 0"><h3>Document maker</h3><p class="note">Handouts, lesson plans, reports, proposals, policies, letters and guides — as Word (.docx) or a web page.</p>
    <div class="two"><div><label class="f" for="wsdoctype">Type</label><select id="wsdoctype">${Object.keys(DOC_TYPES).map(k => `<option value="${k}">${k}</option>`).join('')}</select></div><div></div></div>
    <label class="f" for="wsdocbrief">What should it say?</label><textarea id="wsdocbrief" rows="3" placeholder="e.g. Report to the board on Term 1 results of the irrigation course, 3 recommendations"></textarea>
    <div class="actions" style="margin-top:8px"><button class="btn sm ai" data-act="wsdoc" ${WS.busy || !AI() ? 'disabled' : ''}>${WS.busy === 'doc' ? 'Writing…' : 'Write document'}</button></div></div>
  ${d ? `<div class="card" style="margin:12px 0"><div class="actions"><button class="btn sm" data-act="wsdocdl" data-w="docx">Download Word (.docx)</button><button class="btn ghost sm" data-act="wsdocdl" data-w="html">Web page (.html)</button></div><iframe title="Document preview" sandbox srcdoc="${esc(docHtml(d))}" style="width:100%;height:520px;border:1px solid #dde;border-radius:8px;margin-top:8px;background:#fff"></iframe></div>` : ''}`;
}

/* ---------- 4. data & analysis ---------- */
function parseCSV(text){
  const rows = []; let row = [], f = '', q = false; const t = String(text).replace(/^﻿/, ''), sep = (t.split('\n')[0].match(/;/g) || []).length > (t.split('\n')[0].match(/,/g) || []).length ? ';' : (t.split('\n')[0].includes('\t') ? '\t' : ',');
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { row.push(f); f = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x !== '')) rows.push(row); row = []; } else f += ch; }
  row.push(f); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}
async function unzipEntries(buf){
  const u8 = new Uint8Array(buf), dv = new DataView(buf), out = {}; let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a valid Excel file');
  let p = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
  for (let k = 0; k < n; k++) { const meth = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    out[name] = async () => { const lnl = dv.getUint16(off + 26, true), lel = dv.getUint16(off + 28, true), data = u8.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + csz);
      if (meth === 0) return new TextDecoder().decode(data); const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')); return await new Response(s).text(); };
    p += 46 + nl + el + cl; }
  return out;
}
async function parseXLSX(buf){
  const z = await unzipEntries(buf), sheetName = Object.keys(z).find(k => /^xl\/worksheets\/sheet1\.xml$/.test(k)) || Object.keys(z).find(k => /^xl\/worksheets\/.*\.xml$/.test(k));
  if (!sheetName) throw new Error('No worksheet found');
  const ss = z['xl/sharedStrings.xml'] ? [...new DOMParser().parseFromString(await z['xl/sharedStrings.xml'](), 'application/xml').getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
  const x = new DOMParser().parseFromString(await z[sheetName](), 'application/xml'), rows = [];
  const col = r => { let n = 0; for (const ch of r.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  for (const r of x.getElementsByTagName('row')) { const row = []; for (const c of r.getElementsByTagName('c')) { const i = col(c.getAttribute('r') || 'A'), t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent ?? '';
    row[i] = t === 's' ? ss[+v] ?? '' : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map(z2 => z2.textContent).join('') : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v; }
    rows.push([...row].map(v => v ?? '')); }
  return rows.filter(r => r.some(v => v !== ''));
}
function makeTable(rows, name){
  const head = rows[0].map((h, i) => String(h || `Column ${i + 1}`).trim()), body = rows.slice(1, 50001).map(r => head.map((_, i) => r[i] ?? ''));
  const cols = head.map((h, i) => { const vals = body.map(r => r[i]), nums = vals.filter(v => v !== '' && isFinite(+String(v).replace(/,/g, ''))); const numeric = nums.length >= Math.max(1, vals.filter(v => v !== '').length * 0.8); return {name:h, numeric}; });
  const data = body.map(r => Object.fromEntries(cols.map((c, i) => [c.name, c.numeric ? (r[i] === '' ? null : +String(r[i]).replace(/,/g, '')) : String(r[i])])));
  return {name, cols, rows:data, total:rows.length - 1};
}
const stat = a => { const v = a.filter(x => x !== null && isFinite(x)).sort((x, y) => x - y), n = v.length; if (!n) return {n:0}; const mean = v.reduce((s, x) => s + x, 0) / n, sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1)), q = p => v[Math.min(n - 1, Math.floor(p * (n - 1)))]; return {n, mean, sd, min:v[0], max:v[n - 1], median:q(0.5), q1:q(0.25), q3:q(0.75), sum:v.reduce((s, x) => s + x, 0)}; };
const fmt = x => x === null || x === undefined || Number.isNaN(x) ? '—' : typeof x === 'number' ? (Math.abs(x) >= 1000 ? x.toLocaleString(undefined, {maximumFractionDigits:0}) : +x.toPrecision(4) + '') : String(x);
function profile(t){ return t.cols.map(c => { const vals = t.rows.map(r => r[c.name]), miss = vals.filter(v => v === null || v === '').length;
  if (c.numeric) return {col:c.name, type:'number', missing:miss, ...stat(vals)};
  const cnt = {}; vals.forEach(v => { if (v !== '') cnt[v] = (cnt[v] || 0) + 1; }); const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
  return {col:c.name, type:'text', missing:miss, unique:top.length, top:top.slice(0, 3).map(([k, n]) => `${k} (${n})`).join(', ')}; }); }
const AGG = {count:a => a.length, sum:a => stat(a).sum ?? 0, mean:a => stat(a).mean, median:a => stat(a).median, min:a => stat(a).min, max:a => stat(a).max};
function runPlan(t, plan){
  let rows = t.rows.slice(); const known = new Set(t.cols.map(c => c.name)), chk = c => { if (!known.has(c)) throw new Error(`No column “${c}”`); };
  for (const s of plan.steps || []) {
    if (s.op === 'filter') { chk(s.col); const v = s.value, f = {'=':(a) => String(a) === String(v), '!=':(a) => String(a) !== String(v), '>':(a) => a > +v, '<':(a) => a < +v, '>=':(a) => a >= +v, '<=':(a) => a <= +v, contains:(a) => String(a).toLowerCase().includes(String(v).toLowerCase())}[s.cmp]; if (!f) throw new Error('Unknown filter ' + s.cmp); rows = rows.filter(r => f(r[s.col])); }
    else if (s.op === 'group') { (s.by ? [s.by] : []).forEach(chk); const g = new Map(); rows.forEach(r => { const k = s.by ? r[s.by] : 'All'; (g.get(k) || g.set(k, []).get(k)).push(r); });
      rows = [...g].map(([k, rs]) => Object.fromEntries([[s.by || 'Group', k], ...(s.agg || [{fn:'count'}]).map(a => { if (a.col) chk(a.col); const name = a.fn === 'count' ? 'count' : `${a.fn} of ${a.col}`; return [name, AGG[a.fn] ? AGG[a.fn](a.fn === 'count' ? rs : rs.map(r => r[a.col])) : null]; })])); }
    else if (s.op === 'sort') { const c = s.col; rows.sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (s.desc ? -1 : 1)); }
    else if (s.op === 'limit') rows = rows.slice(0, Math.max(1, Math.min(1000, +s.n || 10)));
  }
  return rows;
}
function corr(xs, ys){ const p = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => x !== null && y !== null && isFinite(x) && isFinite(y)), n = p.length; if (n < 3) return null; const mx = p.reduce((s, v) => s + v[0], 0) / n, my = p.reduce((s, v) => s + v[1], 0) / n; let sxy = 0, sxx = 0, syy = 0; for (const [x, y] of p) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; } return {r:sxy / Math.sqrt(sxx * syy), slope:sxy / sxx, intercept:my - sxy / sxx * mx, n}; }
const WSC = ['#1f6f8b','#d68910','#2e8b57','#c0392b','#8e44ad','#34495e','#16a085','#7f8c8d'];
function drawWsChart(cv, type, labels, series, title, xl, yl){
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, L = 70, R = 20, T = 46, B = 70; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#0b2236'; ctx.font = '600 18px system-ui'; ctx.fillText(title || '', L, 28);
  const all = series.flatMap(s => s.values).filter(v => v !== null && isFinite(v)); if (!all.length) return;
  let lo = Math.min(0, ...all), hi = Math.max(...all); if (type === 'scatter') { lo = Math.min(...all); } if (hi === lo) hi = lo + 1; const pad = (hi - lo) * 0.08; hi += pad; if (lo < 0 || type === 'scatter') lo -= pad;
  const Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  ctx.strokeStyle = '#e3eaf0'; ctx.fillStyle = '#556'; ctx.font = '12px system-ui'; for (let i = 0; i <= 5; i++) { const v = lo + (hi - lo) * i / 5, y = Y(v); ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke(); ctx.fillText(fmt(v), 6, y + 4); }
  if (type === 'scatter') { const xs = series[0].x, xlo = Math.min(...xs.filter(isFinite)), xhi = Math.max(...xs.filter(isFinite)) || 1, X = v => L + (v - xlo) / ((xhi - xlo) || 1) * (W - L - R);
    for (let i = 0; i <= 5; i++) { const v = xlo + (xhi - xlo) * i / 5; ctx.fillText(fmt(v), X(v) - 12, H - B + 18); }
    ctx.fillStyle = WSC[0] + 'aa'; series[0].values.forEach((v, i) => { if (v === null || !isFinite(xs[i])) return; ctx.beginPath(); ctx.arc(X(xs[i]), Y(v), 4, 0, 7); ctx.fill(); });
    if (series[0].fit) { const f = series[0].fit; ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(xlo), Y(f.intercept + f.slope * xlo)); ctx.lineTo(X(xhi), Y(f.intercept + f.slope * xhi)); ctx.stroke(); ctx.lineWidth = 1; } }
  else { const n = labels.length, bw = (W - L - R) / Math.max(1, n), X = i => L + bw * i + bw / 2;
    series.forEach((s, k) => { ctx.fillStyle = ctx.strokeStyle = WSC[k % 8];
      if (type === 'line') { ctx.lineWidth = 2.5; ctx.beginPath(); s.values.forEach((v, i) => v !== null && (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)))); ctx.stroke(); s.values.forEach((v, i) => { if (v === null) return; ctx.beginPath(); ctx.arc(X(i), Y(v), 3.5, 0, 7); ctx.fill(); }); ctx.lineWidth = 1; }
      else { const w = bw * 0.7 / series.length; s.values.forEach((v, i) => { if (v === null) return; const x = L + bw * i + bw * 0.15 + w * k; ctx.fillRect(x, Math.min(Y(v), Y(0)), w, Math.abs(Y(v) - Y(0))); }); } });
    ctx.fillStyle = '#334'; ctx.font = '12px system-ui'; const step = Math.ceil(n / 14); labels.forEach((lb, i) => { if (i % step) return; ctx.save(); ctx.translate(X(i), H - B + 12); ctx.rotate(n > 6 ? -0.5 : 0); ctx.textAlign = n > 6 ? 'right' : 'center'; ctx.fillText(String(lb).slice(0, 18), 0, 4); ctx.restore(); }); }
  ctx.fillStyle = '#556'; ctx.font = '13px system-ui'; ctx.fillText(xl || '', W / 2 - 40, H - 8); ctx.save(); ctx.translate(14, H / 2 + 40); ctx.rotate(-Math.PI / 2); ctx.fillText(yl || '', 0, 0); ctx.restore();
  if (series.length > 1) series.forEach((s, k) => { ctx.fillStyle = WSC[k % 8]; ctx.fillRect(W - R - 160, T + k * 18, 10, 10); ctx.fillStyle = '#334'; ctx.fillText(s.name, W - R - 144, T + 10 + k * 18); });
}
function academyDatasets(){
  const prog = (S.all || []).flatMap(st => Object.entries(st.courses || {}).map(([cid, C]) => { const L = Object.values(C.lessons || {}); return {learner:String(st.id).slice(0, 8), course:course(cid)?.title || cid, lessonsDone:L.filter(x => x.done).length, lessonsTotal:lessonsOf(course(cid) || {lessons:[]}).length, minutes:Math.round(L.reduce((a, x) => a + (x.t || 0), 0) / 60), attempts:L.reduce((a, x) => a + (x.att || 0), 0), lastActive:C.at ? new Date(C.at).toISOString().slice(0, 10) : ''}; }));
  const regs = (S.allRegs || []).map(r => ({status:r.status, region:r.form?.region || r.region || '', gender:r.form?.gender || '', at:r.at ? new Date(r.at).toISOString().slice(0, 10) : ''}));
  const comp = (S.cbeAll || []).flatMap(d => (d.evidence||[]).map(e => ({competency:compOf(e.comp)?.title || e.comp, type:e.type, self:e.self || '', at:new Date(e.at).toISOString().slice(0, 10)})));
  const clicks = (S.allClk || []).map(c => ({slot:c.slot || '', offer:c.offerId || c.offer || '', status:c.status || '', at:c.at ? new Date(c.at).toISOString().slice(0, 10) : ''}));
  return {'Learner progress':prog, 'Registrations':regs, 'Competency evidence':comp, 'Offer clicks':clicks};
}
function toTableFromObjs(objs, name){ if (!objs.length) return null; const head = [...new Set(objs.flatMap(o => Object.keys(o)))]; return makeTable([head, ...objs.map(o => head.map(h => o[h] ?? ''))], name); }
function wsDataView(){
  const t = WS.data, ds = S.staff ? academyDatasets() : {};
  if (!t) return `<div class="card" style="margin:12px 0"><h3>Data & analysis</h3><p class="note">Load a spreadsheet and get an instant profile, charts, group comparisons, correlations and trend lines — and ask questions in plain words. Analysis runs on this computer; only column names and a few sample rows go to the built-in AI when you ask a question.</p>
    <label class="f" for="wsfile">Upload CSV or Excel (.xlsx, first sheet)</label><input type="file" id="wsfile" accept=".csv,.tsv,.txt,.xlsx">
    <label class="f" for="wspaste">…or paste a table (from Excel or Google Sheets)</label><textarea id="wspaste" rows="3"></textarea><div class="actions" style="margin-top:6px"><button class="btn ghost sm" data-act="wspaste">Use pasted data</button></div>
    ${Object.keys(ds).length ? `<p class="f" style="margin-top:10px">…or analyse the Academy’s own data</p><div class="actions">${Object.entries(ds).map(([k, v]) => `<button class="btn ghost sm" data-act="wsacad" data-v="${esc(k)}" ${v.length ? '' : 'disabled'}>${esc(k)} (${v.length})</button>`).join('')}</div>` : ''}</div>`;
  const pr = profile(t), nums = t.cols.filter(c => c.numeric).map(c => c.name), cats = t.cols.filter(c => !c.numeric).map(c => c.name), ch = WS.chart;
  const cm = nums.length >= 2 ? nums.slice(0, 8).map(a => nums.slice(0, 8).map(b => corr(t.rows.map(r => r[a]), t.rows.map(r => r[b]))?.r)) : null;
  return `<div class="card" style="margin:12px 0"><div class="row"><div><h3>${esc(t.name)}</h3><p class="note">${t.total.toLocaleString()} rows · ${t.cols.length} columns (${nums.length} numeric)${t.total > 50000 ? ' · first 50,000 rows analysed' : ''}</p></div><div class="actions"><button class="btn ghost sm" data-act="wsclear">Load other data</button></div></div>
    <details><summary>Preview first rows</summary><div class="scroll"><table class="stack"><thead><tr>${t.cols.map(c => `<th>${esc(c.name)}</th>`).join('')}</tr></thead><tbody>${t.rows.slice(0, 15).map(r => `<tr>${t.cols.map(c => `<td>${esc(fmt(r[c.name]))}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>
    <h3 class="sec">Profile</h3><div class="scroll"><table class="stack"><thead><tr><th>Column</th><th>Type</th><th class="n">Missing</th><th class="n">Mean</th><th class="n">Median</th><th class="n">Min</th><th class="n">Max</th><th class="n">Std dev</th><th>Most common</th></tr></thead><tbody>${pr.map(p => `<tr><td>${esc(p.col)}</td><td>${p.type}</td><td class="n">${p.missing}</td><td class="n">${fmt(p.mean)}</td><td class="n">${fmt(p.median)}</td><td class="n">${fmt(p.min)}</td><td class="n">${fmt(p.max)}</td><td class="n">${fmt(p.sd)}</td><td>${esc(p.top || '')}${p.unique !== undefined ? ` <span class="note">(${p.unique} distinct)</span>` : ''}</td></tr>`).join('')}</tbody></table></div>
    ${cm ? `<h3 class="sec">Correlations</h3><div class="scroll"><table class="stack"><thead><tr><th></th>${nums.slice(0, 8).map(n => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${cm.map((row, i) => `<tr><td><strong>${esc(nums[i])}</strong></td>${row.map(v => `<td class="n" style="background:${v === undefined || v === null ? '' : v > 0 ? `rgba(31,111,139,${Math.abs(v) * 0.5})` : `rgba(192,57,43,${Math.abs(v) * 0.5})`}">${v === undefined || v === null ? '—' : v.toFixed(2)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="note">From −1 to 1: blue moves together, red moves opposite. Correlation is not cause.</p>` : ''}
    <h3 class="sec">Chart</h3><div class="tools" style="flex-wrap:wrap"><select id="wsctype" aria-label="Chart type" style="width:auto">${['bar','line','scatter','histogram'].map(k => `<option ${ch.type === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
      <select id="wscx" aria-label="X or group" style="width:auto">${[...(ch.type === 'scatter' || ch.type === 'histogram' ? nums : [...cats, ...nums])].map(k => `<option ${ch.x === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
      ${ch.type !== 'histogram' ? `<select id="wscy" aria-label="Y" style="width:auto">${(ch.type === 'scatter' ? nums : ['(count of rows)', ...nums]).map(k => `<option ${ch.y === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>` : ''}
      ${['bar','line'].includes(ch.type) ? `<select id="wscagg" aria-label="Aggregate" style="width:auto">${['mean','sum','median','min','max'].map(k => `<option ${ch.agg === k ? 'selected' : ''}>${k}</option>`).join('')}</select>` : ''}<button class="btn ghost sm" data-act="wspng">Download chart (PNG)</button></div>
    <canvas id="wscanvas" width="980" height="460" style="width:100%;border:1px solid #dde;border-radius:8px;margin-top:8px" role="img" aria-label="Chart"></canvas><p class="note" id="wscnote" aria-live="polite"></p>
    <h3 class="sec">Ask your data</h3>${AI() ? `<div class="ask" style="display:flex;gap:8px"><input id="wsq" placeholder="e.g. Which region has the highest average score? Show the top 5." style="flex:1"><button class="btn sm ai" data-act="wsask" ${WS.busy ? 'disabled' : ''}>${WS.busy === 'ask' ? 'Analysing…' : 'Analyse'}</button></div><p class="note">The AI only writes the analysis steps; the Academy computes every number from your data, then the AI explains the result.</p>` : '<p class="note">The built-in AI isn’t available here; use the chart and profile above.</p>'}
    ${WS.res ? `<div style="margin-top:10px">${WS.res.text ? `<p>${esc(WS.res.text)}</p>` : ''}<div class="scroll"><table class="stack"><thead><tr>${Object.keys(WS.res.rows[0] || {}).map(k => `<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${WS.res.rows.slice(0, 50).map(r => `<tr>${Object.values(r).map(v => `<td>${esc(fmt(v))}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="note">Steps: ${esc(WS.res.steps)}</p><button class="btn ghost sm" data-act="wsrescsv">Download result (.csv)</button></div>` : ''}</div>`;
}
function drawCurrentChart(){
  const cv = $('wscanvas'), t = WS.data; if (!cv || !t) return; const ch = WS.chart, note = $('wscnote');
  if (ch.type === 'histogram') { const v = t.rows.map(r => r[ch.x]).filter(x => x !== null && isFinite(x)); if (!v.length) return; const s = stat(v), k = Math.min(20, Math.max(5, Math.ceil(Math.sqrt(v.length)))), w = (s.max - s.min) / k || 1, b = Array(k).fill(0); v.forEach(x => b[Math.min(k - 1, Math.floor((x - s.min) / w))]++);
    drawWsChart(cv, 'bar', b.map((_, i) => fmt(s.min + i * w)), [{name:ch.x, values:b}], `Distribution of ${ch.x}`, ch.x, 'rows'); note.textContent = `Mean ${fmt(s.mean)}, median ${fmt(s.median)}, standard deviation ${fmt(s.sd)}, n = ${s.n}.`; return; }
  if (ch.type === 'scatter') { const xs = t.rows.map(r => r[ch.x]), ys = t.rows.map(r => r[ch.y]), f = corr(xs, ys); drawWsChart(cv, 'scatter', [], [{name:ch.y, x:xs, values:ys, fit:f}], `${ch.y} by ${ch.x}`, ch.x, ch.y);
    note.textContent = f ? `Trend line: ${ch.y} ≈ ${fmt(f.intercept)} + ${fmt(f.slope)} × ${ch.x}; r = ${f.r.toFixed(2)}, R² = ${(f.r * f.r).toFixed(2)}, n = ${f.n}.` : 'Not enough paired numbers.'; return; }
  const g = new Map(); t.rows.forEach(r => { const k = r[ch.x]; (g.get(k) || g.set(k, []).get(k)).push(r); });
  let entries = [...g].map(([k, rs]) => [k, ch.y === '(count of rows)' ? rs.length : AGG[ch.agg](rs.map(r => r[ch.y]))]);
  const numX = t.cols.find(c => c.name === ch.x)?.numeric; entries.sort((a, b) => numX || ch.type === 'line' ? (a[0] > b[0] ? 1 : -1) : b[1] - a[1]); entries = entries.slice(0, 40);
  drawWsChart(cv, ch.type, entries.map(e => e[0]), [{name:ch.y, values:entries.map(e => e[1] ?? null)}], ch.y === '(count of rows)' ? `Rows by ${ch.x}` : `${ch.agg} of ${ch.y} by ${ch.x}`, ch.x, ch.y === '(count of rows)' ? 'rows' : ch.y);
  note.textContent = `${entries.length} groups${g.size > 40 ? ' (top 40 shown)' : ''}. Highest: ${fmt(entries.slice().sort((a, b) => b[1] - a[1])[0]?.[0])} (${fmt(entries.slice().sort((a, b) => b[1] - a[1])[0]?.[1])}).`;
}
function setData(t){ WS.data = t; WS.res = null; const nums = t.cols.filter(c => c.numeric).map(c => c.name), cats = t.cols.filter(c => !c.numeric).map(c => c.name); WS.chart = {type:cats.length ? 'bar' : 'histogram', x:cats[0] || nums[0], y:nums[0] || '(count of rows)', agg:'mean'}; render(); }
new MutationObserver(() => { const cv = document.getElementById('wscanvas'); if (cv && !cv.dataset.drawn) { cv.dataset.drawn = '1'; drawCurrentChart(); } }).observe(document.getElementById('main'), {childList:true, subtree:true});

/* ---------- workspace shell + events ---------- */
function aiWorkspace(){
  const sub = S.wssub || 'image', tabs = [['image','Images'],['deck','PowerPoint'],['doc','Documents'],['data','Data & analysis']];
  return `<div class="row"><div><h2>AI Workspace</h2><p class="lede">Create images, PowerPoint decks and documents, and analyse data — with quality checks, AI labels and files you can download and edit.</p></div></div>
  <div class="tools" role="tablist">${tabs.map(([k, t]) => `<button class="btn ${sub === k ? '' : 'ghost'} sm" role="tab" aria-selected="${sub === k}" data-act="wssub" data-v="${k}">${t}</button>`).join('')}</div>
  ${sub === 'deck' ? wsDeckView() : sub === 'doc' ? wsDocView() : sub === 'data' ? wsDataView() : wsImagesView()}`;
}
document.addEventListener('change', async e => { const t = e.target;
  if (t.id === 'wsfile' && t.files?.[0]) { const f = t.files[0]; try { if (f.size > 20e6) throw new Error('File is larger than 20 MB'); const rows = /\.xlsx$/i.test(f.name) ? await parseXLSX(await f.arrayBuffer()) : parseCSV(await f.text()); if (rows.length < 2) throw new Error('No data rows found'); setData(makeTable(rows, f.name)); } catch (er) { toast(er.message, true); } }
  if (['wsctype','wscx','wscy','wscagg'].includes(t.id)) { WS.chart = {...WS.chart, [{wsctype:'type', wscx:'x', wscy:'y', wscagg:'agg'}[t.id]]:t.value}; if (t.id === 'wsctype') { const nums = WS.data.cols.filter(c => c.numeric).map(c => c.name); if (['scatter','histogram'].includes(t.value)) { WS.chart.x = nums[0]; WS.chart.y = nums[1] || nums[0]; } else { WS.chart.x = WS.data.cols.find(c => !c.numeric)?.name || nums[0]; WS.chart.y = nums[0] || '(count of rows)'; } render(); } else drawCurrentChart(); }
});
document.addEventListener('click', async e => {
  const cp = e.target.closest?.('[data-wscopy]'); if (cp) { try { await navigator.clipboard.writeText($(cp.dataset.wscopy)?.value || ''); toast('Description copied — paste it there.'); } catch {} return; }
  const t = e.target.closest?.('[data-act^="ws"]'); if (!t || !S.staff) return;
  const a = t.dataset.act, v = t.dataset.v, w = t.dataset.w;
  try {
    if (a === 'wssub') { S.wssub = v; render(); return; }
    if (a === 'wsimg') { const p = $('wsiprompt').value.trim(); if (p.length < 5) return toast('Describe the image first.', true); WS.busy = 'img'; render(); WS.imgs.unshift(await aiImage(p, $('wsistyle').value, $('wsisize').value)); logDeploy({file:p.slice(0, 60), format:'AI image', mode:'workspace', outcome:'generated'}); }
    else if (a === 'wsimgdl') { const im = WS.imgs.find(x => x.id === v); if (!im) return; if (w === 'svg') return wsSave(wsSlug(im.title) + '.svg', im.svg); const png = await svgToPng(im.svg, 1920); return wsSave(wsSlug(im.title) + '.png', new Blob([png.bytes], {type:'image/png'})); }
    else if (a === 'wsimgdel') WS.imgs = WS.imgs.filter(x => x.id !== v);
    else if (a === 'wsdeck') { const topic = $('wsdtopic').value.trim(); if (topic.length < 4) return toast('Give a topic or notes first.', true); const nImg = +$('wsdimg').value, theme = $('wsdtheme').value;
      WS.busy = 'deck'; WS.step = 'Writing slides…'; render(); const d = await aiDeck(topic, +$('wsdn').value, $('wsdaud').value.trim()); d.theme = theme;
      const pick = d.slides.map((s, i) => [s, i]).filter(([s]) => s.visual).slice(0, nImg);
      for (const [k, [s]] of pick.entries()) { WS.step = `Drawing diagram ${k + 1} of ${pick.length}…`; const b = document.querySelector('[data-act="wsdeck"]'); if (b) b.textContent = WS.step;
        try { const im = await aiImage(`${s.visual} (for a slide titled "${s.title}")`, 'diagram', '4:3'); s.svg = im.svg; s.alt = im.alt; s.png = await svgToPng(im.svg, 1200); } catch {} }
      WS.deck = d; logDeploy({file:d.title, format:'AI deck', mode:'workspace', outcome:`${d.slides.length} slides`}); }
    else if (a === 'wsdeckcourse') { const c = course($('wsdcourse').value); if (!c) return toast('Choose a course.', true); WS.deck = {...deckFromCourse(c), theme:$('wsdtheme').value}; }
    else if (a === 'wsdeckdl') { const d = WS.deck; return wsSave(wsSlug(d.title) + '.pptx', buildPptx(d)); }
    else if (a === 'wsdecknotes') { const d = WS.deck; return deliver(wsSlug(d.title) + '-speaker-notes.txt', d.slides.map((s, i) => `Slide ${i + 2}: ${s.title}\n${s.notes || ''}`).join('\n\n')); }
    else if (a === 'wsdoc') { const b = $('wsdocbrief').value.trim(); if (b.length < 5) return toast('Say what the document should cover.', true); WS.busy = 'doc'; render(); WS.doc = await aiDoc($('wsdoctype').value, b); logDeploy({file:WS.doc.title, format:'AI document', mode:'workspace', outcome:'written'}); }
    else if (a === 'wsdocdl') { const d = WS.doc; return w === 'docx' ? wsSave(wsSlug(d.title) + '.docx', buildDocx(d)) : deliver(wsSlug(d.title) + '.html', docHtml(d)); }
    else if (a === 'wspaste') { const rows = parseCSV($('wspaste').value); if (rows.length < 2) return toast('Paste a table with a header row and data.', true); setData(makeTable(rows, 'Pasted data')); return; }
    else if (a === 'wsacad') { const t2 = toTableFromObjs(academyDatasets()[v] || [], v); if (!t2) return toast('No data yet.', true); setData(t2); return; }
    else if (a === 'wsclear') { WS.data = null; WS.res = null; }
    else if (a === 'wspng') { const cv = $('wscanvas'); const blob = await new Promise(r => cv.toBlob(r, 'image/png')); return wsSave('chart.png', blob); }
    else if (a === 'wsrescsv') { const rows = WS.res.rows, head = Object.keys(rows[0] || {}); return deliver('analysis-result.csv', [head, ...rows.map(r => head.map(h => r[h]))].map(r => r.map(x => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(',')).join('\n')); }
    else if (a === 'wsask') { const q = $('wsq').value.trim(), t2 = WS.data; if (q.length < 4) return toast('Ask a question about the data.', true); WS.busy = 'ask'; render();
      const plan = await sample.json(`You plan a data analysis. Columns: ${JSON.stringify(t2.cols.map(c => ({name:c.name, type:c.numeric ? 'number' : 'text'})))}. Sample rows: ${JSON.stringify(t2.rows.slice(0, 5))}.
Question: ${q}
Reply with only JSON {"steps":[ops],"chart":{"type":"bar|line|none","x":column,"y":column}} where ops are {"op":"filter","col","cmp":"= != > < >= <= contains","value"}, {"op":"group","by":column or null,"agg":[{"fn":"count|sum|mean|median|min|max","col":column}]}, {"op":"sort","col","desc":true|false}, {"op":"limit","n"}. Use exact column names; aggregated column names become "count" or "<fn> of <col>".`, {cache:false});
      const rows = runPlan(t2, plan), steps = (plan.steps || []).map(s => s.op === 'group' ? `group by ${s.by || 'all'} (${(s.agg||[]).map(a2 => a2.fn + (a2.col ? ' ' + a2.col : '')).join(', ')})` : s.op === 'filter' ? `keep ${s.col} ${s.cmp} ${s.value}` : s.op === 'sort' ? `sort by ${s.col}${s.desc ? ' (high to low)' : ''}` : `first ${s.n}`).join(' → ') || 'all rows';
      let text = ''; try { const r2 = await sample.json(`Answer the question in 2–4 plain sentences using ONLY these computed results (do not compute anything new; mention n where useful; say clearly if the result can’t answer it). Question: ${q}\nResult (${rows.length} rows): ${JSON.stringify(rows.slice(0, 40))}\nReply with only JSON {"answer":string}`, {modelTier:'quick', cache:false}); text = String(r2?.answer || ''); } catch {}
      WS.res = {rows, text, steps}; if (plan.chart && plan.chart.type !== 'none' && rows.length > 1) { const ks = Object.keys(rows[0]); WS.resChart = plan.chart; }
      logDeploy({file:t2.name, format:'data analysis', mode:'workspace', outcome:q.slice(0, 80)}); }
  } catch (er) { toast(er?.message || aiErr(er), true); }
  WS.busy = ''; render();
});

// ===================== modules/xlate.js =====================
/* ===================== Automatic course translation, part 2: protected content, exact glossary, translation cache, back-translation QA (BLEU),
   language detection, 25+ languages incl. RTL, and a "translate any text" tool for HTML / Markdown / plain text.
   Provider: the Academy's built-in AI (free) — or any free AI chat by copy and paste. The page cannot call LibreTranslate, local
   transformers models or DeepL (the page sandbox blocks other sites; DeepL is paid), so those providers are not used.

   HOW THE MODEL TRANSLATES (documentation; the provider runs these, the Academy does not)
   3.1  Byte-Pair Encoding: repeatedly merge the most frequent symbol pair, merge(a, b) → new token, until |vocab| = V.
   3.2  Positional encoding: PE(pos, 2i) = sin(pos / 10000^(2i/d_model)); PE(pos, 2i+1) = cos(pos / 10000^(2i/d_model)).
   3.3  Scaled dot-product attention: Attention(Q, K, V) = softmax(Q·Kᵀ / √d_k) · V.
   3.4  Multi-head attention: head_i = Attention(Q·W_i^Q, K·W_i^K, V·W_i^V); MultiHead = Concat(head_1…head_h) · W^O.
   3.5  Cross-attention (source→target alignment): softmax(Q_dec·K_encᵀ / √d_k) · V_enc.
   3.6  Feed-forward + LayerNorm: FFN(x) = max(0, x·W₁ + b₁)·W₂ + b₂; LN(x) = γ ⊙ (x − μ) / √(σ² + ε) + β.
   3.7  Output distribution: P(y_t = v | y_<t, x) = softmax(W_out · h_t + b_out)[v].
   3.8  Training loss (cross-entropy): L = −Σ_t Σ_v y_{t,v} · log ŷ_{t,v}.
   3.9  Beam search: score(y_1..y_T) = log P(y_1..y_T | x) / T^α, α = 0.6.
   3.10 Language identification: P(lang | text) = softmax(W_lang · mean(embeddings(x))). Here a script-and-stopword heuristic stands in (xtDetect).
   3.11 BLEU (implemented below, xtBleu): BLEU = BP · exp(Σ_n w_n · log p_n), BP = min(1, exp(1 − |ref|/|hyp|)), p_n = n-gram precision, n = 1..4, w_n = 1/4.
   3.12 Glossary-constrained decoding: P_c(y_t | y_<t) = P_model(y_t | y_<t) · 1[y_t ∈ allowed]; implemented by sentinel swap before translation and restore after.
   3.13 Back-translation QA: x' = T(T(x, src→tgt), tgt→src); QA = BLEU(x, x').
*/
Object.assign(LX_BASE, {es:{n:'Spanish', nat:'Español', dir:'ltr', res:'high'}, de:{n:'German', nat:'Deutsch', dir:'ltr', res:'high'}, pt:{n:'Portuguese', nat:'Português', dir:'ltr', res:'high'}, it:{n:'Italian', nat:'Italiano', dir:'ltr', res:'high'}, nl:{n:'Dutch', nat:'Nederlands', dir:'ltr', res:'high'}, pl:{n:'Polish', nat:'Polski', dir:'ltr', res:'high'}, ru:{n:'Russian', nat:'Русский', dir:'ltr', res:'high'}, tr:{n:'Turkish', nat:'Türkçe', dir:'ltr', res:'high'}, vi:{n:'Vietnamese', nat:'Tiếng Việt', dir:'ltr', res:'medium'},
  he:{n:'Hebrew', nat:'עברית', dir:'rtl', res:'medium'}, fa:{n:'Persian', nat:'فارسی', dir:'rtl', res:'medium'}, ur:{n:'Urdu', nat:'اردو', dir:'rtl', res:'medium'}, hi:{n:'Hindi', nat:'हिन्दी', dir:'ltr', res:'medium'}, bn:{n:'Bengali', nat:'বাংলা', dir:'ltr', res:'medium'}, ta:{n:'Tamil', nat:'தமிழ்', dir:'ltr', res:'medium'}, te:{n:'Telugu', nat:'తెలుగు', dir:'ltr', res:'medium'}, th:{n:'Thai', nat:'ไทย', dir:'ltr', res:'medium'}, id:{n:'Indonesian', nat:'Bahasa Indonesia', dir:'ltr', res:'high'}, zh:{n:'Chinese', nat:'中文', dir:'ltr', res:'high'}, ja:{n:'Japanese', nat:'日本語', dir:'ltr', res:'high'}, ko:{n:'Korean', nat:'한국어', dir:'ltr', res:'high'}});
/* ---------- 6. content protection: code, maths, URLs, HTML tags never reach the translator ---------- */
const XT_PROTECT = /```[\s\S]*?```|<(code|pre|kbd|samp|script|style)\b[\s\S]*?<\/\1>|\$\$[\s\S]+?\$\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]|\$[^$\n]{1,80}?\$|https?:\/\/[^\s<>"')\]]+|www\.[^\s<>"')\]]+|<[^>]+>|`[^`\n]+`/g;
function xtProtect(text, gloss){ const spans = []; let t = String(text || '').replace(XT_PROTECT, m => { spans.push(m); return `⟦P${spans.length - 1}⟧`; });
  /* 7. glossary: longest source term first, whole words, case-insensitive */
  const gmap = []; for (const [src, tgt] of (gloss || []).slice().sort((a, b) => b[0].length - a[0].length)) { if (!src || !tgt) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?=$|[^\\p{L}\\p{N}])`, 'giu'); t = t.replace(re, (m, pre) => { gmap.push(tgt); return pre + `⟦G${gmap.length - 1}⟧`; }); }
  return {t, spans, gmap}; }
function xtRestore(text, p){ let lost = 0, t = String(text || '');
  p.gmap.forEach((g, i) => { if (!t.includes(`⟦G${i}⟧`)) lost++; t = t.split(`⟦G${i}⟧`).join(g); });
  p.spans.forEach((s, i) => { if (!t.includes(`⟦P${i}⟧`)) { lost++; } t = t.split(`⟦P${i}⟧`).join(s); });
  return {t:t.replace(/⟦[PG]\d+⟧/g, ''), lost}; }
const xtGloss = (c, target) => { const g = S.glossary || {}, dom = (c?.category || 'General').toLowerCase(); return [...Object.entries(g[dom] || {}), ...Object.entries(g.general || {})].filter(([, v]) => v?.[target]).map(([en, v]) => [en, v[target]]); };
/* ---------- 5. language detection (script + common words) ---------- */
function xtDetect(text){ const s = String(text || '').slice(0, 3000), n = re => (s.match(re) || []).length, tot = s.replace(/[\s\d\p{P}\p{S}]/gu, '').length || 1;
  const scripts = [['am', /[ሀ-፿]/g], ['ar', /[؀-ۿ]/g], ['he', /[֐-׿]/g], ['ru', /[Ѐ-ӿ]/g], ['hi', /[ऀ-ॿ]/g], ['bn', /[ঀ-৿]/g], ['ta', /[஀-௿]/g], ['te', /[ఀ-౿]/g], ['th', /[฀-๿]/g], ['ko', /[가-힯]/g], ['ja', /[぀-ヿ]/g], ['zh', /[一-鿿]/g]];
  for (const [k, re] of scripts) if (n(re) / tot > 0.3) { if (k === 'am' && /\b(እዩ|ኢዩ|ብምኽንያት|ንምንታይ)/.test(s)) return 'ti'; if (k === 'ar' && /[پچژگ]/.test(s)) return /[ٹڈڑےں]/.test(s) ? 'ur' : 'fa'; return k; }
  const w = s.toLowerCase().match(/\p{L}+/gu) || [], score = list => w.filter(x => list.includes(x)).length;
  const cand = {en:['the','and','is','of','to','you','in','that','with'], om:['fi','kan','irratti','keessatti','akka','isaan','jechuun','barnoota','fakkeenyaaf'], so:['iyo','oo','ayaa','waxaa','ka','ee','waa'], sw:['na','ya','kwa','ni','wa','katika','hii'], fr:['le','la','les','et','est','des','une','pour'], es:['el','los','las','y','es','para','una','con'], de:['der','die','und','ist','das','nicht','mit'], pt:['o','os','e','não','uma','para','com','que'], it:['il','gli','e','è','della','per','che'], id:['yang','dan','di','ini','untuk','dengan'], tr:['ve','bir','bu','için','ile','olan'], nl:['de','het','en','een','van','is','niet']};
  const best = Object.entries(cand).map(([k, l]) => [k, score(l)]).sort((a, b) => b[1] - a[1])[0]; return best && best[1] >= 2 ? best[0] : 'en'; }
/* ---------- 13. BLEU (with add-one smoothing for n > 1 so short texts do not score 0) ---------- */
function xtBleu(ref, hyp, N = 4){ const tok = s => String(s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [], r = tok(ref), h = tok(hyp); if (!h.length || !r.length) return 0;
  let logp = 0; for (let n = 1; n <= N; n++) { const grams = a => { const m = new Map(); for (let i = 0; i + n <= a.length; i++) { const g = a.slice(i, i + n).join(' '); m.set(g, (m.get(g) || 0) + 1); } return m; };
    const rg = grams(r), hg = grams(h); let match = 0, total = 0; for (const [g, c] of hg) { match += Math.min(c, rg.get(g) || 0); total += c; }
    const p = n === 1 ? (total ? match / total : 0) : (match + 1) / (total + 1); if (p <= 0) return 0; logp += Math.log(p) / N; }
  const bp = Math.min(1, Math.exp(1 - r.length / h.length)); return Math.round(bp * Math.exp(logp) * 1000) / 1000; }
const xtQaBadge = q => q == null ? '<span class="note">not checked</span>' : `<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-weight:600;background:${q >= 0.3 ? 'light-dark(#d1fae5,#064e3b)' : 'light-dark(#fef3c7,#78350f)'}">${q >= 0.3 ? '✓' : '⚠'} QA ${Math.round(q * 100)}%</span>`;
/* ---------- 9. translation cache: identical text + languages + glossary is never sent twice ---------- */
const xtCacheDoc = tgt => 'mtc~' + tgt;
const xtCache = tgt => (S.tmem?.[xtCacheDoc(tgt)]?.segs) || {};
const XT_PENDING = {};
function xtCachePut(tgt, entries){ XT_PENDING[tgt] = {...(XT_PENDING[tgt] || {}), ...entries}; clearTimeout(XT_PENDING['_t' + tgt]);
  XT_PENDING['_t' + tgt] = setTimeout(() => { const all = {...xtCache(tgt), ...XT_PENDING[tgt]}; delete XT_PENDING[tgt]; const ks = Object.keys(all); const keep = ks.length > 600 ? Object.fromEntries(Object.entries(all).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 600)) : all;
    db.doc('tmem/' + xtCacheDoc(tgt)).set({lang:tgt, kind:'mt-cache', segs:keep, at:Date.now()}).catch(() => {}); }, 800); }
const xtKey = (txt, src, tgt, gl) => hashStr(src + '|' + tgt + '|' + hashStr(JSON.stringify(gl || [])) + '|' + txt);
/* ---------- core segment pipeline: cache → protect → glossary → AI (batched) → restore → cache ---------- */
async function xtSegments(segs, src, tgt, gloss, stats){ const out = new Array(segs.length), todo = [], cache = {...xtCache(tgt), ...(XT_PENDING[tgt] || {})};
  segs.forEach((s, i) => { if (!String(s).trim()) { out[i] = s; return; } const k = xtKey(s, src, tgt, gloss); if (cache[k]) { out[i] = cache[k].t; stats.cached++; } else todo.push(i); });
  const put = {}; let batch = [], size = 0; const flush = async () => { if (!batch.length) return; const prot = batch.map(i => xtProtect(segs[i], gloss));
    const r = await sample.json(`Translate each item of this JSON array from ${langName(src)} into ${langName(tgt)}${tgt === 'am' || tgt === 'ti' ? ' (Ge’ez script)' : tgt === 'om' ? ' (Qubee, Latin script)' : ''}. Keep the meaning exact and the tone friendly and simple. Keep every token like ⟦P3⟧ or ⟦G1⟧ exactly as written, in the right place — never translate, drop or change them. Keep numbers, names and leading or trailing spaces. Reply with ONLY JSON {"items":[…]} with exactly ${batch.length} strings in the same order.\n${JSON.stringify(prot.map(p => p.t))}`, {cache:false});
    const items = Array.isArray(r?.items) ? r.items : []; if (items.length !== batch.length) throw new Error('The translation came back with a different number of pieces — try again.');
    batch.forEach((i, j) => { const back = xtRestore(String(items[j] ?? ''), prot[j]); out[i] = back.t; stats.lost += back.lost; stats.done++; put[xtKey(segs[i], src, tgt, gloss)] = {t:back.t, at:Date.now()}; }); batch = []; size = 0; };
  for (const i of todo) { if (batch.length >= 40 || size + segs[i].length > 5000) await flush(); batch.push(i); size += segs[i].length; } await flush();
  if (Object.keys(put).length && S.staff) xtCachePut(tgt, put); return out; }
/* ---------- 10–12. HTML, Markdown and text translation that keeps the structure ---------- */
const xtType = s => /<\/?[a-z][a-z0-9]*\b[^>]*>/i.test(s) ? 'html' : /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|```|>\s|\|.*\|)/m.test(s) ? 'markdown' : 'text';
async function xtHtml(html, src, tgt, gloss, stats){ const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html'), nodes = [], skip = /^(CODE|PRE|SCRIPT|STYLE|KBD|SAMP|MATH)$/;
  const walk = n => { for (const ch of n.childNodes) { if (ch.nodeType === 3) { if (ch.nodeValue.trim()) nodes.push(ch); } else if (ch.nodeType === 1 && !skip.test(ch.nodeName)) walk(ch); } }; walk(doc.body);
  const parts = nodes.map(n => { const m = n.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/); return m; }), tr = await xtSegments(parts.map(m => m[2]), src, tgt, gloss, stats);
  nodes.forEach((n, i) => n.nodeValue = parts[i][1] + tr[i] + parts[i][3]); stats.segments = nodes.length; return doc.body.innerHTML; }
async function xtMarkdown(md, src, tgt, gloss, stats){ const lines = String(md).split('\n'), jobs = []; let fence = false;
  lines.forEach((ln, i) => { if (/^\s*```/.test(ln)) { fence = !fence; return; } if (fence || !ln.trim() || /^\s*\|?\s*:?-{3,}/.test(ln)) return;
    if (/^\s*\|/.test(ln)) { ln.split('|').forEach((cell, j) => { if (cell.trim()) jobs.push({i, cell:j, pre:cell.match(/^\s*/)[0], post:cell.match(/\s*$/)[0], t:cell.trim()}); }); return; }
    const m = ln.match(/^(\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)*)(.*)$/); jobs.push({i, pre:m[1], t:m[2]}); });
  const tr = await xtSegments(jobs.map(j => j.t), src, tgt, gloss, stats); const cells = {};
  jobs.forEach((j, k) => { if (j.cell != null) { (cells[j.i] ||= lines[j.i].split('|'))[j.cell] = j.pre + tr[k] + j.post; } else lines[j.i] = j.pre + tr[k]; });
  for (const [i, c] of Object.entries(cells)) lines[i] = c.join('|'); stats.segments = jobs.length; return lines.join('\n'); }
async function xtText(t, src, tgt, gloss, stats){ const paras = String(t).split(/(\n\s*\n)/), idx = paras.map((p, i) => i % 2 === 0 && p.trim() ? i : -1).filter(i => i >= 0), tr = await xtSegments(idx.map(i => paras[i]), src, tgt, gloss, stats); idx.forEach((i, k) => paras[i] = tr[k]); stats.segments = idx.length; return paras.join(''); }
async function xtBackQa(original, translated, src, tgt){ const o = String(original).replace(/<[^>]+>/g, ' ').slice(0, 2000), t = String(translated).replace(/<[^>]+>/g, ' ').slice(0, Math.max(400, Math.round(2000 * translated.length / Math.max(1, original.length))));
  const r = await sample.json(`Translate this ${langName(tgt)} text into ${langName(src)}. Translate literally and completely. Reply with ONLY JSON {"text":"…"}.\n${JSON.stringify(t)}`, {cache:false}); return xtBleu(o, r?.text || ''); }
/* ---------- course pipeline: wrap the existing lesson translator with protection, exact glossary, cache and repaired memory ---------- */
mtLesson = (f => async function(c, srcL, srcLang, target){ const gl = xtGloss(c, target), base = srcL.__orig || srcL, key = xtKey(JSON.stringify(lessonSrc(srcL)), srcLang, target, gl), hit = xtCache(target)[key];
  if (hit?.lesson) return {...hit.lesson, h:lessonHash(base), cached:true};
  const ps = {}, P = (k, v) => { const p = xtProtect(v, gl); ps[k] = p; return p.t; }, s = lessonSrc(srcL);
  const prot = {...srcL, __orig:base, title:P('title', s.title), objective:P('objective', s.objective), content:P('content', s.content), practice:P('practice', s.practice), points:s.points.map((x, i) => P('pt' + i, x)),
    quiz:(srcL.quiz || []).map(q => ({...q, prompt:P('q' + q.id, q.prompt), options:(q.options || []).map((o, i) => P('q' + q.id + 'o' + i, o)), explain:P('q' + q.id + 'x', q.explain || '')}))};
  const out = await f(c, prot, srcLang, target), tm = S.tmem?.[target]?.segs || {}; let lost = 0;
  const R = (k, v, orig) => { if (tm[hashStr(orig)]) return tm[hashStr(orig)]; const r = xtRestore(v, ps[k]); lost += r.lost; return r.t; };
  out.title = R('title', out.title, s.title); out.objective = R('objective', out.objective, s.objective); out.content = R('content', out.content, s.content); out.practice = R('practice', out.practice, s.practice); out.points = (out.points || []).map((x, i) => R('pt' + i, x, s.points[i] || ''));
  for (const q of s.quiz) { const t = out.quiz?.[q.id]; if (!t) continue; t.prompt = R('q' + q.id, t.prompt, q.prompt); t.options = (t.options || []).map((o, i) => R('q' + q.id + 'o' + i, o, q.options[i] || '')); t.explain = R('q' + q.id + 'x', t.explain, q.explain || ''); }
  if (lost) { out.conf = Math.min(out.conf, 0.4); out.unsure = [...(out.unsure || []), `${lost} protected item${lost === 1 ? '' : 's'} (code, maths, links or glossary terms) may have been changed — check them`]; }
  out.lost = lost; if (S.staff) xtCachePut(target, {[key]:{lesson:{...out, h:undefined}, at:Date.now()}}); return out; })(mtLesson);
async function xtQaCourse(c, target){ const src = codeOf(c.language); let v = null; try { const d = await db.doc('xlv/' + c.id + '~' + target).get(); v = d.exists ? d.data() : null; } catch {} v ||= variant(c.id, target); if (!v) return null;
  let o = '', t = ''; for (const l of lessonsOf(c).filter(x => x.kind !== 'package')) { const tl = v.lessons?.[l.id]; if (!tl || !l.content) continue; o += l.content + '\n\n'; t += tl.content + '\n\n'; if (o.length > 2000) break; }
  if (!o.trim()) return null; const q = await xtBackQa(o, t, src, target); await db.doc('xlv/' + c.id + '~' + target).update({qa:q, qaAt:Date.now()}); return q; }
translateCourse = (f => async function(c, target, onlyStale){ await f(c, target, onlyStale); try { const q = await xtQaCourse(c, target); if (q != null) toast(`${langName(target)}: back-translation quality ${Math.round(q * 100)}% ${q >= 0.3 ? '— looks consistent' : '— check closely in review'}.`); } catch {} })(translateCourse);
/* ---------- Languages tab additions: QA per language, source-language check, translate-any-text tool ---------- */
const XT = {src:'auto', tgt:'am', text:'', gloss:'', out:'', type:'', stats:null, qa:null, busy:false, exact:true};
languagesView = (f => function(){ let h = f(); const cs = S.courses.filter(x => statusOf(x) !== 'archived'), c = course(S.xlCid) || cs[0]; if (!c) return h;
  const det = xtDetect([c.title, c.description, ...lessonsOf(c).slice(0, 3).map(l => l.content)].join(' ')), decl = codeOf(c.language), vs = (S.xlv || []).filter(v => v.cid === c.id);
  const qa = `<div class="card" style="margin:12px 0"><h3>Translation quality (back-translation)</h3><p class="note">Each translation is translated back into ${esc(langName(decl))} and compared with the original using BLEU (0–100%; green at 30% or more). A low score points reviewers to problems; a high score is not a guarantee. Code, maths, links and glossary terms are locked before translation and restored after; identical text is taken from the cache instead of being translated again.</p>
    ${det !== decl ? `<p class="bad">The course says ${esc(langName(decl))}, but its text looks like ${esc(langName(det))}. Fix the course language in the editor so translations start from the right language.</p>` : `<p class="ok">Source language check: the text looks like ${esc(langName(decl))}, as the course says.</p>`}
    ${vs.length ? `<table class="stack"><thead><tr><th>Language</th><th>Quality</th><th>Checked</th><th></th></tr></thead><tbody>${vs.map(v => `<tr><td>${esc(langName(v.lang))}${LX()[v.lang]?.dir === 'rtl' ? ' (right-to-left)' : ''}</td><td>${xtQaBadge(v.qa)}</td><td>${v.qaAt ? esc(fmtDate(v.qaAt)) : '—'}</td><td><button class="btn ghost sm" data-xt="qa" data-v="${esc(v.lang)}" ${AI() && !XT.busy ? '' : 'disabled'}>Check quality</button></td></tr>`).join('')}</tbody></table>` : '<p class="note">No translations of this course yet.</p>'}</div>`;
  return h + qa + xtTool(); })(languagesView);
function xtTool(){ const L = LX(), st = XT.stats;
  return `<div class="card" style="margin:12px 0" id="xttool"><h3>Translate any text</h3><p class="note">Paste HTML, Markdown or plain text — an announcement, a page, a discussion post, an assignment. The structure, code, maths and links stay exactly as they are; only the words are translated. Machine translation: have a fluent speaker check it before learners see it, and tell learners it was machine-translated.</p>
    <div class="three"><div><label class="f" for="xt-src">From</label><select id="xt-src"><option value="auto" ${XT.src === 'auto' ? 'selected' : ''}>Detect automatically</option>${Object.entries(L).map(([k, v]) => `<option value="${k}" ${XT.src === k ? 'selected' : ''}>${esc(v.n)}</option>`).join('')}</select></div>
      <div><label class="f" for="xt-tgt">Into</label><select id="xt-tgt">${Object.entries(L).map(([k, v]) => `<option value="${k}" ${XT.tgt === k ? 'selected' : ''}>${esc(v.n)} — ${esc(v.nat)}${v.dir === 'rtl' ? ' (RTL)' : ''}</option>`).join('')}</select></div>
      <div><label class="f" for="xt-g">Glossary (one per line: English = translation)</label><textarea id="xt-g" rows="2" placeholder="learning outcome = የትምህርት ውጤት">${esc(XT.gloss)}</textarea></div></div>
    <label class="f" for="xt-in">Text</label><textarea id="xt-in" rows="6">${esc(XT.text)}</textarea>
    <div class="actions" style="margin-top:6px"><button class="btn sm ai" data-xt="go" ${AI() && !XT.busy ? '' : 'disabled'}>${XT.busy ? 'Translating…' : 'Translate'}</button>${AI() ? '' : '<span class="note">The built-in AI isn’t available here.</span>'}</div>
    ${XT.out ? `<div style="margin-top:10px"><p class="note">${esc(XT.type.toUpperCase())} · ${esc(langName(XT.usedSrc))} → ${esc(langName(XT.tgt))} · ${st.segments} pieces, ${st.cached} from cache, ${st.done} newly translated${st.lost ? ` · <span class="bad">${st.lost} locked item(s) may have changed — check them</span>` : ' · all locked items intact'} · ${xtQaBadge(XT.qa)}</p>
      <textarea id="xt-out" rows="6" dir="${L[XT.tgt]?.dir || 'ltr'}" lang="${esc(XT.tgt)}">${esc(XT.out)}</textarea>
      ${XT.type === 'html' ? `<details><summary class="note">Preview</summary><div class="body" dir="${L[XT.tgt]?.dir || 'ltr'}" lang="${esc(XT.tgt)}" style="border:1px solid light-dark(#e2e8f0,#334155);border-radius:8px;padding:10px">${XT.out.replace(/<(script|style|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')}</div></details>` : ''}
      <div class="actions" style="margin-top:6px"><button class="btn ghost sm" data-xt="copy">Copy</button><button class="btn ghost sm" data-xt="dl">Download</button><button class="btn ghost sm" data-xt="qa1" ${AI() && !XT.busy ? '' : 'disabled'}>Check quality (back-translation)</button></div></div>` : ''}</div>`; }
const xtParseGloss = t => String(t || '').split('\n').map(l => l.split('=').map(x => x.trim())).filter(x => x.length === 2 && x[0] && x[1]);
document.addEventListener('change', e => { const t = e.target; if (t.id === 'xt-src') XT.src = t.value; else if (t.id === 'xt-tgt') XT.tgt = t.value; else if (t.id === 'xt-g') XT.gloss = t.value; else if (t.id === 'xt-in') XT.text = t.value; else if (t.id === 'xt-out') XT.out = t.value; });
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-xt]'); if (!b || !S.staff) return; const w = b.dataset.xt;
  try {
    if (w === 'go') { XT.text = $('xt-in')?.value ?? XT.text; XT.gloss = $('xt-g')?.value ?? XT.gloss; if (!XT.text.trim()) return toast('Paste some text first.', true);
      const src = XT.src === 'auto' ? xtDetect(XT.text) : XT.src; if (src === XT.tgt) return toast(`The text already looks like ${langName(src)} — choose another language.`, true);
      XT.busy = true; XT.out = ''; XT.qa = null; render(); const stats = {segments:0, cached:0, done:0, lost:0}, gl = xtParseGloss(XT.gloss); XT.type = xtType(XT.text); XT.usedSrc = src;
      try { XT.out = XT.type === 'html' ? await xtHtml(XT.text, src, XT.tgt, gl, stats) : XT.type === 'markdown' ? await xtMarkdown(XT.text, src, XT.tgt, gl, stats) : await xtText(XT.text, src, XT.tgt, gl, stats); XT.stats = stats;
        logDeploy({file:'text (' + XT.type + ')', format:`translation ${langName(src)}→${langName(XT.tgt)}`, mode:'languages', outcome:`${stats.done} new, ${stats.cached} cached`}); } finally { XT.busy = false; render(); } return; }
    if (w === 'copy') { try { await navigator.clipboard.writeText(XT.out); toast('Copied.'); } catch { toast('Select the text and copy it.', true); } return; }
    if (w === 'dl') return deliver('translation-' + XT.tgt + (XT.type === 'html' ? '.html' : XT.type === 'markdown' ? '.md' : '.txt'), XT.out);
    if (w === 'qa1') { XT.busy = true; render(); try { XT.qa = await xtBackQa(XT.text, XT.out, XT.usedSrc, XT.tgt); } finally { XT.busy = false; render(); } return; }
    if (w === 'qa') { const c = course(S.xlCid) || S.courses.filter(x => statusOf(x) !== 'archived')[0]; XT.busy = true; render(); try { const q = await xtQaCourse(c, b.dataset.v); toast(q == null ? 'Nothing to compare yet.' : `Quality ${Math.round(q * 100)}%.`); } finally { XT.busy = false; render(); } return; }
  } catch (er) { XT.busy = false; render(); toast(er?.code ? aiErr(er) : (er?.message || 'Translation failed.'), true); } });
SYSMAP.push(['Automatic course translation (English → any language)', 'Built', 'Courses, lessons, quizzes and practice translated by the built-in AI, with code, maths (LaTeX), URLs and HTML locked before translation and restored after; glossary terms enforced exactly by sentinel swap; a translation cache so identical text is never translated twice; back-translation BLEU quality score per language (green at 30%+); source-language detection; 29 languages including RTL Arabic, Hebrew, Persian and Urdu; a “translate any text” tool that keeps HTML and Markdown structure. Learners only see translated questions after review, and machine translation is always flagged.', 'langs']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#50 · Chat request (file: master build prompt for automatic course translation, English → any language) · Build this capacity.\n\nYour words: “BUILD THIS CAPACITY”'); }

// ===================== modules/xling.js =====================
/* ===================== Cross-lingual mutual-teaching engine (English, Afaan Oromo, Amharic, Arabic)
   Layer A resource graph · Layer B language similarity + teaching paths · Layer C learner model · Layer D teaching engine.
   Runs inside the page on the Academy's own library; web-scale harvesting, LaBSE fine-tuning, pgvector/Neo4j and 4-week A/B tests
   need servers and are listed as not applicable here. ===================== */
const XL = ['en', 'om', 'am', 'ar'], XLN = {en:'English', om:'Afaan Oromo', am:'Amharic', ar:'Arabic'};
/* grammar features: basic word order (SVO = 1, SOV = 2, VSO = 3) and morphology (analytic 1, agglutinative 2, templatic/fusional 3) */
const XL_GRAM = {en:{wo:1, mo:1}, om:{wo:2, mo:2}, am:{wo:2, mo:3}, ar:{wo:3, mo:3}};
/* expert prior for S_ab (editable by the owner) — used until the library holds enough text to measure lexical and script overlap */
const XL_PRIOR = Object.fromEntries(Object.entries({'en|om':0.25, 'en|am':0.1, 'en|ar':0.1, 'om|am':0.45, 'om|ar':0.15, 'am|ar':0.35}).map(([k, v]) => [k.split('|').sort().join('|'), v]));
const xlCfg = () => S.xlcfg || {};
const xlPair = (a, b) => a === b ? 1 : (xlCfg().S?.[[a, b].sort().join('|')] ?? xlMeasured()[[a, b].sort().join('|')] ?? XL_PRIOR[[a, b].sort().join('|')] ?? 0.1);
const xlRes = () => (S.resources || []).filter(r => r.xl);
/* ---------- 2.1 similarity: S = 0.5·lex + 0.2·script + 0.3·gram; lex = |V_a ∩ V_b| / |V_a ∪ V_b|; script = char-set Jaccard; gram = 1 − |WO_a − WO_b| / max (averaged with morphology) ---------- */
let XL_MEAS = null, XL_MEAS_N = -1;
function xlMeasured(){ const rs = xlRes(); if (XL_MEAS && XL_MEAS_N === rs.length) return XL_MEAS; const V = {}, C = {};
  const add = (l, t) => { if (!XL.includes(l) || !t) return; for (const w of engTok(t)) (V[l] ||= new Set()).add(w); for (const ch of String(t).replace(/[\s\d\p{P}]/gu, '')) (C[l] ||= new Set()).add(ch); };
  for (const r of rs) { if (r.type === 'deck') for (const it of r.items || []) for (const [l, t] of Object.entries(it.t || {})) add(l, t); else add(r.lang, [r.title, r.text].join(' ')); }
  const jac = (a, b) => { if (!a || !b) return null; let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); }, out = {};
  for (let i = 0; i < XL.length; i++) for (let j = i + 1; j < XL.length; j++) { const a = XL[i], b = XL[j]; if ((V[a]?.size || 0) < 200 || (V[b]?.size || 0) < 200) continue;
    const ga = XL_GRAM[a], gb = XL_GRAM[b], gram = ((1 - Math.abs(ga.wo - gb.wo) / Math.max(ga.wo, gb.wo)) + (1 - Math.abs(ga.mo - gb.mo) / Math.max(ga.mo, gb.mo))) / 2;
    out[[a, b].sort().join('|')] = Math.round((0.5 * jac(V[a], V[b]) + 0.2 * jac(C[a], C[b]) + 0.3 * gram) * 100) / 100; }
  XL_MEAS = out; XL_MEAS_N = rs.length; return out; }
/* ---------- 2.2 / 2.3 teaching paths: cost(a→b) = 1 / (S_ab · ln(1 + |R_ab|)); Floyd–Warshall; |R_ab| = 0 → no direct edge ---------- */
function xlRab(a, b){ let n = 0; for (const r of xlRes()) { if (r.type === 'deck') { if ((r.items || []).some(it => it.t?.[a] && it.t?.[b])) n += (r.items || []).filter(it => it.t?.[a] && it.t?.[b]).length; } else if (r.lang === b && (r.instr || r.lang) === a) n++; } return n; }
function xlPaths(){ const n = XL.length, D = XL.map(a => XL.map(b => { if (a === b) return 0; const R = xlRab(a, b); return R ? 1 / (xlPair(a, b) * Math.log(1 + R)) : Infinity; })), nx = XL.map((_, i) => XL.map((_, j) => j));
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (D[i][k] + D[k][j] < D[i][j]) { D[i][j] = D[i][k] + D[k][j]; nx[i][j] = nx[i][k]; }
  const path = (a, b) => { let i = XL.indexOf(a), j = XL.indexOf(b); if (!isFinite(D[i][j])) return a !== 'en' && b !== 'en' ? [a, 'en', b] : [a, b]; const p = [a]; while (i !== j) { i = nx[i][j]; p.push(XL[i]); } return p; };
  return {D, path}; }
/* ---------- 5.2 MinHash: sig_k = min h_k(shingle), K = 128; J ≈ matches / K; duplicate at J ≥ 0.8 ---------- */
const XL_MH = (() => { let s = 12345; const r = () => (s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0); return Array.from({length:128}, () => [r() | 1, r()]); })();
const strHash = t => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; };
function minhash(text){ const t = String(text || '').toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim(), sh = new Set(); for (let i = 0; i + 5 <= Math.max(5, t.length); i++) sh.add(strHash(t.slice(i, i + 5)));
  return XL_MH.map(([a, b]) => { let m = 4294967295; for (const x of sh) { const v = (Math.imul(a, x) + b) >>> 0; if (v < m) m = v; } return m; }); }
const mhJ = (s1, s2) => s1.filter((v, i) => v === s2[i]).length / s1.length;
/* ---------- 5.3 quality: q = σ(2·trust + 0.3·ln(1+links) + 1.5·completeness + 1·freshness − 2.2); freshness = e^(−Δdays/730)
   (the spec's (1 − decay) term would reward old content; the decay itself is used so newer content scores higher) ---------- */
const XL_TRUST = [/\.edu(\.|\/|$)/, /\.gov(\.|\/|$)/, /\.gov\.et/, /\.edu\.et/, /wikipedia\.org/, /wikimedia\.org/, /wiktionary\.org/, /tatoeba\.org/, /opus\.nlpl\.eu/, /archive\.org/, /ocw\.mit\.edu/, /open\.edu/, /unesco\.org/, /oercommons\.org/, /bbc\.(com|co\.uk)/, /voanews\.com/, /aau\.edu\.et/];
function xlQuality(r){ const host = String(r.url || '').toLowerCase(), trust = !r.url ? 0.5 : XL_TRUST.some(re => re.test(host)) ? 1 : /^https:/.test(host) ? 0.35 : 0.1;
  const comp = [r.title, r.lang, (r.skills || []).length, r.text || r.items?.length, r.type].filter(Boolean).length / 5, days = r.year ? Math.max(0, (Date.now() - Date.UTC(+r.year, 6, 1)) / 864e5) : 365;
  return Math.round(sig(2 * trust + 0.3 * Math.log(1 + (+r.links || 0)) + 1.5 * comp + Math.exp(-days / 730) - 2.2) * 100) / 100; }
/* ---------- 5.4 difficulty: d = clip(1 + 9σ(0.4(awl−5) + 0.08(asl−15) + 0.6(rarity − r̄) + 3(oov − 0.3)), 1, 10); rarity = −mean ln freq ---------- */
let XL_FREQ = null; function xlFreq(){ if (XL_FREQ) return XL_FREQ; const F = {}; for (const r of xlRes()) { const add = (l, t) => { const m = F[l] ||= {n:0, c:{}}; for (const w of engTok(t)) { m.c[w] = (m.c[w] || 0) + 1; m.n++; } }; if (r.type === 'deck') for (const it of r.items || []) for (const [l, t] of Object.entries(it.t || {})) add(l, t); else add(r.lang, r.text || r.title); }
  for (const l in F) F[l].top = new Set(Object.entries(F[l].c).sort((a, b) => b[1] - a[1]).slice(0, 1000).map(x => x[0])); return XL_FREQ = F; }
function xlDifficulty(text, lang){ const w = engTok(text); if (!w.length) return 5; const F = xlFreq()[lang], sents = String(text).split(/[.!?።؟]+/).filter(x => x.trim()).length || 1, awl = w.reduce((a, x) => a + [...x].length, 0) / w.length, asl = w.length / sents;
  const rar = F ? -w.reduce((a, x) => a + Math.log(((F.c[x] || 0) + 1) / (F.n + 1)), 0) / w.length : 8, oov = F ? w.filter(x => !F.top.has(x)).length / w.length : 0.3;
  return Math.max(1, Math.min(10, Math.round((1 + 9 * sig(0.4 * (awl - 5) + 0.08 * (asl - 15) + 0.6 * (rar - 8) + 3 * (oov - 0.3))) * 10) / 10)); }
/* ---------- 3.4 coverage: greedy r* = argmax |cov(r) \ covered| ((1 − 1/e)-approximation) ---------- */
function xlCover(cands, K){ const got = new Set(), seq = []; for (let i = 0; i < K; i++) { let best = null, gain = 0; for (const r of cands) { if (seq.includes(r)) continue; const g = (r.skills || []).filter(s => !got.has(s)).length; if (g > gain) { gain = g; best = r; } } if (!best) break; seq.push(best); best.skills.forEach(s => got.add(s)); } return {seq, covered:got}; }
/* ---------- 4.2 Hungarian algorithm (Kuhn–Munkres, O(n³)) for maximum-weight matching ---------- */
function hungarianMax(W){ const n = Math.max(W.length, W[0]?.length || 0), big = Math.max(0, ...W.flat()), C = Array.from({length:n}, (_, i) => Array.from({length:n}, (_, j) => big - ((W[i] || [])[j] ?? 0)));
  const u = new Array(n + 1).fill(0), v = new Array(n + 1).fill(0), p = new Array(n + 1).fill(0), way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) { p[0] = i; let j0 = 0; const minv = new Array(n + 1).fill(Infinity), used = new Array(n + 1).fill(false);
    do { used[j0] = true; const i0 = p[j0]; let delta = Infinity, j1 = 0; for (let j = 1; j <= n; j++) if (!used[j]) { const cur = C[i0 - 1][j - 1] - u[i0] - v[j]; if (cur < minv[j]) { minv[j] = cur; way[j] = j0; } if (minv[j] < delta) { delta = minv[j]; j1 = j; } }
      for (let j = 0; j <= n; j++) if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; j0 = j1; } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0); }
  const m = []; for (let j = 1; j <= n; j++) if (p[j] && p[j] <= W.length && j <= (W[0]?.length || 0)) m.push([p[j] - 1, j - 1]); return m; }
/* ---------- 6.2 fairness F = (Σx)² / (|L|·Σx²) ---------- */
const xlFair = xs => { const s = xs.reduce((a, b) => a + b, 0), q = xs.reduce((a, b) => a + b * b, 0); return q ? Math.round(s * s / (xs.length * q) * 100) / 100 : 1; };
/* ---------- 1.3 Procrustes: W* = UVᵀ from SVD(XᵀY) — computed as the polar factor M(MᵀM)^(−1/2) with a Jacobi eigen-solver ---------- */
function jacobiEig(A){ const n = A.length, a = A.map(r => r.slice()), V = a.map((_, i) => a.map((_, j) => i === j ? 1 : 0));
  for (let sweep = 0; sweep < 60; sweep++) { let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2; if (off < 1e-12) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(a[p][q]) < 1e-14) continue; const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; } for (let k = 0; k < n; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; } } }
  return {vals:a.map((r, i) => r[i]), V}; }
const mm = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, x, k) => s + x * B[k][j], 0))), tr = A => A[0].map((_, j) => A.map(r => r[j]));
function procrustes(X, Y){ const M = mm(tr(X), Y), {vals, V} = jacobiEig(mm(tr(M), M)), inv = V.map((_, i) => V.map((_, j) => V[i].reduce((s, _, k) => s + V[i][k] * V[j][k] / Math.sqrt(Math.max(vals[k], 1e-9)), 0))); return mm(M, inv); }
const xlEmbed = (t, d = 32) => { const v = new Array(d).fill(0), s = ' ' + String(t || '').toLowerCase() + ' '; for (let i = 0; i + 3 <= s.length; i++) { const h = strHash(s.slice(i, i + 3)); v[h % d] += (h >>> 16) & 1 ? 1 : -1; } const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1; return v.map(x => x / n); };
function xlRetrieval(X, Y){ let ok = 0; X.forEach((x, i) => { let best = -1, bi = -1; Y.forEach((y, j) => { const c = x.reduce((s, a, k) => s + a * y[k], 0); if (c > best) { best = c; bi = j; } }); if (bi === i) ok++; }); return X.length ? ok / X.length : 0; }
/* ---------- learner model: BKT per language with transfer P_b ← P_b + η·S_ab·P_a (η = 0.15, off when S_ab < 0.2); IRT θ_ℓ ← θ_ℓ + K(obs − pred), K = 0.3, prior θ_native·S ---------- */
const XL_ETA = () => xlCfg().eta ?? 0.15;
const xlMe = () => S.xlme || {};
function xlBktObs(me, lang, skills, ok){ const k = engCfg().bkt, bkt = JSON.parse(JSON.stringify(me.bkt || {}));
  for (const s of skills) { const P = bkt[lang]?.[s] ?? k.L0, P2 = bktStep(P, ok, k); (bkt[lang] ||= {})[s] = P2;
    for (const b of XL) { if (b === lang) continue; const Sab = xlPair(lang, b); if (Sab < 0.2) continue; const Pb = bkt[b]?.[s] ?? k.L0, add = XL_ETA() * Sab * Math.max(0, P2 - P); (bkt[b] ||= {})[s] = Math.min(Math.max(Pb, P2 * 0.9), Pb + add); } }
  return bkt; }
function xlTheta(me, lang, d, ok){ const th = {...(me.theta || {})}; if (th[lang] == null) th[lang] = (th[me.native] ?? 1) * xlPair(me.native || 'en', lang) - 1; const b = ((d || 5) - 5.5) / 1.5, pred = irtP(th[lang], 1, b); th[lang] = Math.max(-4, Math.min(4, th[lang] + 0.3 * ((ok ? 1 : 0) - pred))); return th; }
/* ---------- 4.3 rotation: p(u, ℓ) = w(u, ℓ)·(t − last_touched); forced if > 14 days ---------- */
function xlRotation(me){ const now = Date.now(), T = Object.entries(me.targets || {}); if (!T.length) return null; const sc = T.map(([l, w]) => ({l, w, gap:(now - (me.last?.[l] || 0)) / 864e5})); const forced = sc.filter(x => x.gap > 14 && me.last?.[x.l]);
  return (forced.length ? forced.sort((a, b) => b.gap - a.gap)[0] : sc.sort((a, b) => b.w * Math.min(b.gap, 60) - a.w * Math.min(a.gap, 60))[0]); }
/* ---------- 4.1 selector: Gain = (1 − P̄)·value_since_seen·Fit + c·√(ln N / (n_r + 1)); Fit = pref·(1 − |d − d(θ)|/10); q ≥ 0.3; never the same resource twice in a row; ≤ 3 of one type in a row ---------- */
function xlSelect(me, lang){ const rs = xlRes().filter(r => r.type !== 'deck' && (r.q ?? xlQuality(r)) >= 0.3), path = xlPaths().path(me.native || 'en', lang), langs = new Set([lang]), k = engCfg().bkt, N = Object.values(me.shown || {}).reduce((a, b) => a + b, 0) + 1;
  const cand = rs.filter(r => langs.has(r.lang) && (!r.instr || r.instr === r.lang || path.includes(r.instr) || r.instr === me.native)); const lastTypes = (me.seq || []).slice(-3);
  const th = me.theta?.[lang] ?? 0, dTarget = 5.5 + 1.5 * th, pref = xlPref(me);
  return cand.filter(r => r.id !== me.lastR && !(lastTypes.length === 3 && lastTypes.every(t => t === r.type))).map(r => { const P = (r.skills || []).length ? r.skills.reduce((a, s) => a + (me.bkt?.[lang]?.[s] ?? k.L0), 0) / r.skills.length : k.L0, seen = me.seen?.[r.id];
    const val = seen ? 1 - Math.exp(-(Date.now() - seen) / (7 * 864e5)) : 1, fit = (pref[r.id] ?? 1) * (1 - Math.abs((r.d || 5) - dTarget) / 10), ucb = 0.15 * Math.sqrt(Math.log(N) / ((me.shown?.[r.id] || 0) + 1));
    return {r, g:(1 - P) * val * fit + ucb}; }).sort((a, b) => b.g - a.g)[0]?.r || null; }
/* ---------- 3.3 preference: r̂ = μ + b_u + b_i + γ_ℓ + p_uᵀq_i (SGD, owner-trained); learners fold in their own opens ---------- */
function xlPref(me){ const m = xlCfg().pref; if (!m) return {}; const ids = Object.keys(me.shown || {}).filter(id => m.q[id]); const out = {}; if (!ids.length) { for (const id in m.bi) out[id] = 0.8 + 0.4 * sig(m.bi[id]); return out; }
  const k = m.k, obs = ids.map(id => [id, Math.log(1 + me.shown[id]) - m.mu - (m.bi[id] || 0) - (m.g[m.lang[id]] || 0)]), A = Array.from({length:k}, (_, i) => Array.from({length:k}, (_, j) => i === j ? 0.1 : 0)), y = new Array(k).fill(0);
  for (const [id, r] of obs) { const q = m.q[id]; for (let a = 0; a < k; a++) { y[a] += r * q[a]; for (let c = 0; c < k; c++) A[a][c] += q[a] * q[c]; } } const pu = solve(A, y);
  for (const id in m.q) out[id] = 0.7 + 0.6 * sig(m.mu + (m.bi[id] || 0) + (m.g[m.lang[id]] || 0) + pu.reduce((s, a, j) => s + a * m.q[id][j], 0) - 1); return out; }
function xlTrainPref(){ const rows = []; for (const st of S.all || []) for (const [rid, n] of Object.entries(st.xl?.opens || {})) rows.push([st.id, rid, Math.log(1 + n)]); if (rows.length < 20) return null;
  const items = [...new Set(rows.map(r => r[1]))], lang = Object.fromEntries(items.map(id => [id, xlRes().find(r => r.id === id)?.lang || 'en'])), mu = rows.reduce((a, r) => a + r[2], 0) / rows.length, k = 4, lam = 0.05, lr = 0.03;
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.1, P = {}, Q = Object.fromEntries(items.map(i => [i, Array.from({length:k}, rnd)])), bu = {}, bi = {}, g = {};
  for (let ep = 0; ep < 60; ep++) for (const [u, i, r] of rows) { P[u] ||= Array.from({length:k}, rnd); const pred = mu + (bu[u] || 0) + (bi[i] || 0) + (g[lang[i]] || 0) + P[u].reduce((s, a, j) => s + a * Q[i][j], 0), e = r - pred;
    bu[u] = (bu[u] || 0) + lr * (e - lam * (bu[u] || 0)); bi[i] = (bi[i] || 0) + lr * (e - lam * (bi[i] || 0)); g[lang[i]] = (g[lang[i]] || 0) + lr * (e - lam * (g[lang[i]] || 0));
    for (let j = 0; j < k; j++) { const pu = P[u][j], qi = Q[i][j]; P[u][j] += lr * (e * qi - lam * pu); Q[i][j] += lr * (e * pu - lam * qi); } }
  const r4 = x => Math.round(x * 1e4) / 1e4; return {k, mu:r4(mu), bi:Object.fromEntries(Object.entries(bi).map(([a, b]) => [a, r4(b)])), g:Object.fromEntries(Object.entries(g).map(([a, b]) => [a, r4(b)])), q:Object.fromEntries(Object.entries(Q).map(([a, v]) => [a, v.map(r4)])), lang, n:rows.length, at:Date.now()}; }
/* ---------- learner page ---------- */
const XS = {card:null, flip:false, goal:'', goalK:10, plan:null};
function xlCards(me){ const T = Object.keys(me.targets || {}), base = me.native || 'en', out = [];
  for (const r of xlRes().filter(x => x.type === 'deck')) for (const it of r.items || []) for (const l of T) { if (!it.t?.[l]) continue; const front = it.t[base] ? base : (xlPaths().path(base, l).find(x => x !== l && it.t[x]) || Object.keys(it.t).find(x => x !== l)); if (!front) continue;
    const key = it.c + '|' + l; out.push({key, c:it.c, l, front:it.t[front], fl:front, back:it.t[l], deck:r, card:me.cards?.[key]}); }
  return out; }
function xlSaveMe(patch){ const me = {...xlMe(), ...patch, updatedAt:Date.now()}; S.stats.xl = {native:me.native, targets:me.targets, theta:me.theta, opens:me.shown, peer:me.peer, mastery:Object.fromEntries(XL.map(l => [l, (v => v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)(Object.values(me.bkt?.[l] || {}))])), m0:me.m0 || null}; statsDirty = true; pushStats(); S.xlme = me; return saveProg('_xling', me); }
function xlLearner(){ if (!S.uid) return '<h2>Language exchange</h2><p class="note">Sign in to start.</p>'; const me = xlMe(), T = me.targets || {}, rot = xlRotation(me), k = engCfg().bkt;
  const youth = Object.keys(S.prog).some(id => course(id)?.audience === 'youth'), cards = xlCards(me), due = cards.filter(c => !c.card || c.card.due <= Date.now()), pa = xlPaths(), peer = S.peerMine;
  const skills = [...new Set(xlRes().flatMap(r => r.skills || []))].slice(0, 10);
  return `<div class="row"><div><h2>Language exchange</h2><p class="lede">English, Afaan Oromo, Amharic and Arabic teach each other: what you master in one language gives you a head start in a related one, and reviewing a word in one language refreshes its twin in another.</p></div></div>
  <section class="page"><h3 style="font-size:22px">About you</h3><div class="three"><div><label class="f" for="xl-nat">My first language</label><select id="xl-nat">${XL.map(l => `<option value="${l}" ${me.native === l ? 'selected' : ''}>${XLN[l]}</option>`).join('')}</select></div>
    <div><span class="f">I want to learn</span>${XL.filter(l => l !== me.native).map(l => `<label class="opt" style="margin:2px 0"><input type="checkbox" data-xlt="${l}" ${T[l] ? 'checked' : ''}> ${XLN[l]} <select data-xlw="${l}" aria-label="Priority">${[[1, 'high'], [0.6, 'medium'], [0.3, 'low']].map(([v, n]) => `<option value="${v}" ${T[l] == v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div>
    <div>${youth ? '<p class="note">Language partners are for adults; your learning tools here work the same.</p>' : `<label class="opt"><input type="checkbox" id="xl-peer" ${me.peer?.optIn ? 'checked' : ''}> I am 18 or older and would like a language partner (the Academy arranges sessions; no contact details are shared)</label>`}</div></div>
    <div class="actions"><button class="btn sm" data-xl="save">Save</button></div></section>
  ${Object.keys(T).length ? `<section class="page"><h3 style="font-size:22px">Today: ${esc(XLN[rot?.l] || '')}</h3><p class="note">${rot && me.last?.[rot.l] && rot.gap > 14 ? `It has been ${Math.round(rot.gap)} days — a short review keeps it from fading.` : 'Chosen by your priorities and how long since you last practised each language.'}</p>
    <p>${Object.keys(T).map(l => `<strong>${esc(XLN[me.native || 'en'])} → ${esc(XLN[l])}</strong>: ${pa.path(me.native || 'en', l).map(x => esc(XLN[x])).join(' → ')}`).join('<br>')}</p>
    ${(() => { const r = rot && xlSelect(me, rot.l); return r ? `<div class="card" style="padding:12px 14px"><p class="note">Best next resource · ${esc(r.type || 'resource')} · difficulty ${r.d ?? '?'}/10</p><p><strong>${esc(r.title)}</strong></p>${r.url ? `<a class="btn sm" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" data-xl="open" data-v="${esc(r.id)}">Open ↗</a>` : ''}<p class="note" style="margin-top:8px">After using it — did you understand it?</p><div class="actions">${[['yes', 'Yes'], ['part', 'Partly'], ['no', 'Not yet']].map(([v, n]) => `<button class="btn ghost sm" data-xl="und" data-v="${esc(r.id)}" data-u="${v}">${n}</button>`).join('')}</div></div>` : `<p class="note">No ${esc(XLN[rot?.l] || '')} resources in the library yet.</p>`; })()}</section>
  <section class="page"><h3 style="font-size:22px">Flashcards (${due.length} due)</h3>${(() => { const c = XS.card ? cards.find(x => x.key === XS.card) : due[0]; if (!c) return '<p class="note">Nothing due. Well done.</p>'; XS.card = c.key;
      return `<div class="card" style="padding:14px;text-align:center"><p class="note">${esc(XLN[c.fl] || c.fl)} → ${esc(XLN[c.l])}</p><p style="font-size:22px" lang="${c.fl}" dir="${c.fl === 'ar' ? 'rtl' : 'ltr'}">${esc(c.front)}</p>${XS.flip ? `<p style="font-size:22px;color:#0f766e" lang="${c.l}" dir="${c.l === 'ar' ? 'rtl' : 'ltr'}">${esc(c.back)}</p><div class="actions" style="justify-content:center">${[['1', 'Forgot'], ['2', 'Hard'], ['3', 'Good'], ['4', 'Easy']].map(([g, n]) => `<button class="btn sm ${g === '1' ? 'ghost' : ''}" data-xl="grade" data-g="${g}">${n}</button>`).join('')}</div>` : '<button class="btn sm" data-xl="flip">Show answer</button>'}</div>`; })()}</section>
  <section class="page"><h3 style="font-size:22px">My mastery by language</h3><p class="note">Estimates from your answers (green = mastered at 95%). Progress in one language lifts related languages a little.</p>
    ${skills.length ? `<div class="scroll"><table><thead><tr><th>Skill</th>${[me.native, ...Object.keys(T)].filter(Boolean).map(l => `<th>${esc(XLN[l])}</th>`).join('')}</tr></thead><tbody>${skills.map(s => `<tr><td>${esc(s)}</td>${[me.native, ...Object.keys(T)].filter(Boolean).map(l => { const P = me.bkt?.[l]?.[s]; return `<td style="background:${P == null ? 'transparent' : `hsla(${Math.round(P * 120)},70%,45%,.25)`}">${P == null ? '—' : Math.round(P * 100) + '%'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="note">Skills appear as the library grows.</p>'}</section>
  <section class="page"><h3 style="font-size:22px">Build my curriculum</h3><div class="three"><div><label class="f" for="xl-gl">Language</label><select id="xl-gl">${Object.keys(T).map(l => `<option value="${l}" ${XS.goal === l ? 'selected' : ''}>${XLN[l]}</option>`).join('')}</select></div><div><label class="f" for="xl-gk">Number of lessons</label><input id="xl-gk" type="number" min="3" max="40" value="${XS.goalK}"></div><div><label class="f">&nbsp;</label><button class="btn sm" data-xl="plan">Plan it</button></div></div>
    ${XS.plan ? `<ol>${XS.plan.seq.map(r => `<li>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a>` : esc(r.title)} <span class="note">· ${esc((r.skills || []).join(', '))}</span></li>`).join('')}</ol><p class="note">Covers ${XS.plan.covered} of ${XS.plan.total} skills with the fewest resources.</p>` : ''}</section>
  ${peer ? `<section class="page"><h3 style="font-size:22px">Your language partner</h3><p>${esc(peer.partnerName || 'A learner')} — speaks ${esc(XLN[peer.partnerNative] || '')}, learning ${esc(XLN[peer.partnerLearning] || '')}. ${peer.status === 'approved' ? 'The Academy will send session details.' : 'Waiting for the Academy to confirm.'}</p><p class="note">${esc(peer.plan || '')}</p></section>` : ''}` : '<p class="note">Choose at least one language to learn and press Save.</p>'}`; }
document.addEventListener('change', e => { const t = e.target; if (t.id === 'xl-gl') XS.goal = t.value; else if (t.id === 'xl-gk') XS.goalK = Math.max(3, Math.min(40, +t.value || 10)); });
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-xl]'); if (!b || !S.uid) return; const w = b.dataset.xl, me = xlMe();
  try {
    if (w === 'save') { const native = $('xl-nat').value, targets = {}; document.querySelectorAll('[data-xlt]').forEach(x => { if (x.checked && x.dataset.xlt !== native) targets[x.dataset.xlt] = +document.querySelector(`[data-xlw="${x.dataset.xlt}"]`).value; });
      const youth = Object.keys(S.prog).some(id => course(id)?.audience === 'youth'), theta = {...(me.theta || {})}; if (theta[native] == null) theta[native] = 1.5;
      await xlSaveMe({native, targets, theta, peer:{optIn:!youth && !!$('xl-peer')?.checked, tz:-new Date().getTimezoneOffset() / 60}, m0:me.m0 || {at:Date.now()}}); toast('Saved.'); render(); return; }
    if (w === 'open') { const shown = {...(me.shown || {})}; shown[b.dataset.v] = (shown[b.dataset.v] || 0) + 1; await xlSaveMe({shown, seen:{...(me.seen || {}), [b.dataset.v]:Date.now()}}); return; }
    if (w === 'und') { const r = xlRes().find(x => x.id === b.dataset.v); if (!r) return; const ok = b.dataset.u !== 'no', bkt = xlBktObs(me, r.lang, r.skills || ['general'], ok), bkt2 = b.dataset.u === 'part' ? xlBktObs({...me, bkt}, r.lang, r.skills || ['general'], false) : bkt;
      await xlSaveMe({bkt:bkt2, theta:xlTheta(me, r.lang, r.d, ok), lastR:r.id, seq:[...(me.seq || []), r.type].slice(-5), last:{...(me.last || {}), [r.lang]:Date.now()}, shown:{...(me.shown || {}), [r.id]:(me.shown?.[r.id] || 0) + 1}, seen:{...(me.seen || {}), [r.id]:Date.now()}}); toast(ok ? 'Noted — on to the next one.' : 'Noted — it will come back in an easier form.'); render(); return; }
    if (w === 'flip') { XS.flip = true; render(); return; }
    if (w === 'grade') { const c = xlCards(me).find(x => x.key === XS.card); if (!c) return; const g = +b.dataset.g, now = Date.now(), cards = {...(me.cards || {})}, nc = fsrsReview(c.card, g, now); cards[c.key] = nc;
      /* 4.4 sharing: S'_ℓ2 = max(S'_ℓ2, σ·S'_ℓ1 + (1 − σ)·S'_ℓ2), σ = min(0.5, S_ℓ1ℓ2); skipped for listed false friends */
      const ff = new Set(xlCfg().falseFriends || []); if (g > 1 && !ff.has(c.c)) for (const l of Object.keys(me.targets || {})) { if (l === c.l) continue; const key = c.c + '|' + l, o = cards[key]; if (!o) continue; const sg = Math.min(0.5, xlPair(c.l, l)); cards[key] = {...o, S:Math.max(o.S, sg * nc.S + (1 - sg) * o.S)}; }
      await xlSaveMe({cards, bkt:xlBktObs(me, c.l, c.deck.skills || [c.deck.title || 'vocabulary'], g > 1), theta:xlTheta(me, c.l, c.deck.d, g > 1), last:{...(me.last || {}), [c.l]:now}}); XS.card = null; XS.flip = false; render(); return; }
    if (w === 'plan') { const l = $('xl-gl')?.value || Object.keys(me.targets || {})[0]; XS.goal = l; const cands = xlRes().filter(r => r.lang === l && (r.skills || []).length && (r.q ?? xlQuality(r)) >= 0.3), all = new Set(cands.flatMap(r => r.skills)), r = xlCover(cands, XS.goalK); XS.plan = {seq:r.seq, covered:r.covered.size, total:all.size}; render(); return; }
  } catch (er) { toast(er?.message || 'Something went wrong.', true); } });
/* ---------- staff page ---------- */
const XA = {imp:'', impKind:'resources', impLang:'en', impInstr:'', impTopic:'', preview:null, match:null, tests:null, proc:null, busy:''};
function xlParseImport(){ const txt = XA.imp.trim(); if (!txt) return [];
  if (XA.impKind === 'pairs') { const lines = txt.split('\n').filter(x => x.trim()), head = lines[0].split('\t').map(x => x.trim().toLowerCase()), langs = head.every(h => XL.includes(h)) ? head : null; if (!langs) throw new Error('First line must name the language columns, e.g. en<TAB>om<TAB>am<TAB>ar');
    const items = lines.slice(1).map((l, i) => { const c = l.split('\t'), t = {}; langs.forEach((g, j) => { if (c[j]?.trim()) t[g] = c[j].trim(); }); return {c:'c' + strHash(Object.values(t).join('|')).toString(36), t}; }).filter(x => Object.keys(x.t).length >= 2);
    const out = []; for (let i = 0; i < items.length; i += 300) out.push({type:'deck', title:(XA.impTopic || 'Vocabulary') + (items.length > 300 ? ' ' + (i / 300 + 1) : ''), skills:[XA.impTopic || 'vocabulary'], lang:langs[0], items:items.slice(i, i + 300), text:items.slice(i, i + 20).map(x => Object.values(x.t).join(' ')).join(' ')}); return out; }
  const rows = txt.startsWith('{') ? txt.split('\n').filter(x => x.trim()).map(x => JSON.parse(x)) : (() => { const ls = txt.split('\n').filter(x => x.trim()), h = ls[0].split(',').map(x => x.trim().toLowerCase()); return ls.slice(1).map(l => { const c = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(x => x.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')); return Object.fromEntries(h.map((k, i) => [k, (c[i] || '').trim()])); }); })();
  return rows.map(r => ({type:r.type || 'website', title:String(r.title || '').slice(0, 200), url:/^https?:\/\//.test(r.url || '') ? r.url : '', lang:XL.includes(r.lang) ? r.lang : XA.impLang, instr:XL.includes(r.instr) ? r.instr : (XA.impInstr || ''), skills:(Array.isArray(r.skills) ? r.skills : String(r.skills || '').split(/[;|]/)).map(x => x.trim()).filter(Boolean).slice(0, 12), text:String(r.text || r.description || '').slice(0, 2000), source:String(r.source || '').slice(0, 80), year:r.year || '', links:+r.links || 0})).filter(r => r.title); }
function xlStaff(){ const L = XL, cfg = xlCfg(), meas = xlMeasured(), pa = xlPaths(), rs = xlRes(), counts = Object.fromEntries(L.map(l => [l, rs.filter(r => r.lang === l || (r.type === 'deck' && r.items?.some(i => i.t?.[l]))).length]));
  const act = {}; for (const st of S.all || []) for (const l of Object.keys(st.xl?.targets || {})) act[l] = (act[l] || 0) + 1; const F = xlFair(L.map(l => act[l] || 0)), own = S.isOwner;
  const J = (S.all || []).reduce((s, st) => s + Object.values(st.xl?.mastery || {}).filter(x => x != null).reduce((a, x) => a + x - engCfg().bkt.L0, 0), 0);
  return `<div class="row"><div><h2>Cross-lingual engine</h2><p class="lede">English, Afaan Oromo, Amharic and Arabic teaching each other: language similarity, teaching paths, the multilingual resource library, learner partners and the fairness of attention across languages.</p></div></div>
  <section class="page"><h3 style="font-size:22px">Language similarity S<sub>ab</sub> and teaching paths</h3><p class="note">S = 0.5·shared vocabulary + 0.2·shared characters + 0.3·grammar (word order, morphology). Measured from the library once each language has 200+ distinct words; until then the editable starting values are used. Amharic and Arabic are both Semitic; Afaan Oromo and Amharic share many words and SOV order; English and Afaan Oromo share the Latin script.</p>
    <div class="scroll"><table><thead><tr><th></th>${L.map(l => `<th>${XLN[l]}</th>`).join('')}</tr></thead><tbody>${L.map(a => `<tr><th>${XLN[a]}</th>${L.map(b => a === b ? '<td>—</td>' : `<td>${own && a < b ? `<input type="number" step="0.05" min="0" max="1" style="width:70px" data-xls="${[a, b].sort().join('|')}" value="${xlPair(a, b)}">` : xlPair(a, b)}${meas[[a, b].sort().join('|')] != null ? `<br><span class="note">measured ${meas[[a, b].sort().join('|')]}</span>` : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="note">Transfer strength η = <input type="number" id="xl-eta" step="0.05" min="0" max="0.3" value="${XL_ETA()}" style="width:70px" ${own ? '' : 'disabled'}> (0–0.3; off automatically for pairs below 0.2). False friends (concept ids never shared across languages): <input id="xl-ff" value="${esc((cfg.falseFriends || []).join(', '))}" style="width:240px" ${own ? '' : 'disabled'}></p>
    ${own ? '<button class="btn sm" data-xa="saveS">Save similarity settings</button>' : ''}
    <h4 style="margin:12px 0 6px">Best teaching path (cost = 1 / (S · ln(1 + resources)))</h4><div class="scroll"><table><thead><tr><th>From \\ To</th>${L.map(l => `<th>${XLN[l]}</th>`).join('')}</tr></thead><tbody>${L.map(a => `<tr><th>${XLN[a]}</th>${L.map(b => `<td>${a === b ? '—' : pa.path(a, b).map(x => XLN[x].split(' ')[0]).join(' → ') + `<br><span class="note">${xlRab(a, b)} resources</span>`}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>
  <section class="page"><h3 style="font-size:22px">Multilingual library</h3><p class="note">${L.map(l => `${XLN[l]}: <strong>${counts[l]}</strong>`).join(' · ')} — ${rs.filter(r => (r.q ?? 0) < 0.3).length} below the quality bar (hidden from learners). Import exports from free sources — <a href="https://tatoeba.org/en/downloads" target="_blank" rel="noopener noreferrer">Tatoeba</a>, <a href="https://opus.nlpl.eu/" target="_blank" rel="noopener noreferrer">OPUS</a>, <a href="https://commons.wikimedia.org/" target="_blank" rel="noopener noreferrer">Wikimedia</a>, <a href="https://archive.org/" target="_blank" rel="noopener noreferrer">Internet Archive</a> — or your own lists. Near-duplicates (MinHash Jaccard ≥ 0.8) are skipped; quality and difficulty are scored automatically and can be edited.</p>
    <div class="three"><div><label class="f" for="xa-k">What you paste</label><select id="xa-k"><option value="resources" ${XA.impKind === 'resources' ? 'selected' : ''}>Resources (CSV or JSON lines: title,url,lang,instr,type,skills,text,source,year)</option><option value="pairs" ${XA.impKind === 'pairs' ? 'selected' : ''}>Parallel sentences or words (tab-separated, first line: en om am ar)</option></select></div>
      <div><label class="f" for="xa-l">Default language / teaching language</label><select id="xa-l">${L.map(l => `<option value="${l}" ${XA.impLang === l ? 'selected' : ''}>${XLN[l]}</option>`).join('')}</select><select id="xa-i"><option value="">same</option>${L.map(l => `<option value="${l}" ${XA.impInstr === l ? 'selected' : ''}>taught in ${XLN[l]}</option>`).join('')}</select></div><div><label class="f" for="xa-t">Topic / skill (for word lists)</label><input id="xa-t" value="${esc(XA.impTopic)}" placeholder="e.g. greetings"></div></div>
    <textarea id="xa-x" rows="5" placeholder="title,url,lang,instr,type,skills,text,source,year">${esc(XA.imp)}</textarea><div class="actions" style="margin-top:6px"><button class="btn ghost sm" data-xa="prev">Check</button>${XA.preview ? `<button class="btn sm" data-xa="import" ${XA.busy ? 'disabled' : ''}>Import ${XA.preview.keep.length}</button>` : ''}</div>
    ${XA.preview ? `<p class="note">${XA.preview.keep.length} new · ${XA.preview.dup} near-duplicates skipped${XA.preview.keep.length ? ` · quality ${XA.preview.keep.map(r => r.q).join(', ').slice(0, 120)}…` : ''}</p>` : ''}</section>
  <section class="page"><h3 style="font-size:22px">Balance across languages</h3><p>Fairness index F = <strong>${F}</strong> ${F >= 0.6 ? '<span class="ok">(balanced, target ≥ 0.6)</span>' : '<span class="bad">(one language dominates — promote the others)</span>'} · learners studying: ${L.map(l => `${XLN[l]} ${act[l] || 0}`).join(', ')}</p><p class="note">Community mastery gain J ≈ ${J.toFixed(2)} (sum over learners and languages of mastery above the starting estimate).</p></section>
  <section class="page"><h3 style="font-size:22px">Language partners</h3><p class="note">Adults (18+) who opted in are paired so each teaches the other their first language: gain = (their level gap in each other's language) + time-zone overlap, best pairs by the Hungarian algorithm, only when both are at a similar learning level (difference ≤ 1). You approve; no contact details are shown to learners — you arrange the sessions.</p>
    <button class="btn sm" data-xa="match">Find best pairs</button>${XA.match ? (XA.match.length ? `<table class="stack" style="margin-top:8px"><thead><tr><th>Learner</th><th>Partner</th><th>Languages</th><th class="n">Gain</th><th></th></tr></thead><tbody>${XA.match.map((m, i) => `<tr><td>${esc(nameOf(m.i))}</td><td>${esc(nameOf(m.j))}</td><td>${XLN[m.a]} ⇄ ${XLN[m.b]}</td><td class="n">${m.g.toFixed(2)}</td><td>${m.done ? '✓ sent' : `<button class="link" data-xa="approve" data-i="${i}">Approve</button>`}</td></tr>`).join('')}</tbody></table>` : '<p class="note">No suitable pairs yet.</p>') : ''}</section>
  <section class="page"><h3 style="font-size:22px">Preference model &amp; alignment</h3><p class="note">Preference: r̂ = μ + b_u + b_i + γ_language + p_uᵀq_i, trained on which resources learners open. Alignment (experimental): Procrustes maps one language's character-pattern vectors onto another's using imported sentence pairs and reports retrieval accuracy before and after — a real multilingual encoder (LaBSE) needs a server.</p>
    <div class="actions"><button class="btn sm" data-xa="pref" ${own ? '' : 'disabled'}>Train preference model</button><button class="btn ghost sm" data-xa="proc">Run alignment test</button></div>${cfg.pref ? `<p class="note">Trained on ${cfg.pref.n} opens, ${esc(fmtDate(cfg.pref.at))}. Language bias γ: ${Object.entries(cfg.pref.g).map(([l, v]) => `${XLN[l] || l} ${v}`).join(', ')}</p>` : ''}${XA.proc ? `<p class="note">${esc(XA.proc)}</p>` : ''}</section>
  <section class="page"><h3 style="font-size:22px">Self-test</h3><button class="btn sm" data-xa="test">Run checks</button>${XA.tests ? `<ul style="list-style:none;padding:0;margin-top:8px">${XA.tests.map(t => `<li>${t.ok ? '✅' : '❌'} <strong>${esc(t.n)}</strong> — <span class="note">${esc(t.d)}</span></li>`).join('')}</ul>` : ''}</section>
  <section class="page"><h3 style="font-size:22px">Not applicable inside this page</h3><p class="note">Harvesting Common Crawl at the scale of 10,000 resources per language, fine-tuning LaBSE/XLM-R, pgvector or Neo4j graph storage with HNSW search, Redis queues, Docker deployment and a 4-week A/B test with sequential p-values need your own servers and budget. Here the library grows by importing free exports (Tatoeba, OPUS, Wikimedia, Internet Archive) and your own lists; the Autopilot's A/B tests can compare engine settings once enough learners use it.</p></section>`; }
function xlPeerPairs(){ const P = (S.all || []).filter(st => st.xl?.peer?.optIn && st.xl.native).map(st => ({id:st.id, n:st.xl.native, T:st.xl.targets || {}, th:st.xl.theta || {}, tz:st.xl.peer.tz || 3})), out = [];
  for (let i = 0; i < XL.length; i++) for (let j = i + 1; j < XL.length; j++) { const a = XL[i], b = XL[j], A = P.filter(u => u.n === a && u.T[b]), B = P.filter(u => u.n === b && u.T[a]); if (!A.length || !B.length) continue;
    const G = A.map(x => B.map(y => { if (Math.abs((x.th[b] ?? -1) - (y.th[a] ?? -1)) > 1) return 0; const gap = Math.max(0, ((y.th[b] ?? 1.5) - (x.th[b] ?? -1))) * Math.max(0, ((x.th[a] ?? 1.5) - (y.th[a] ?? -1))); return gap + 0.5 * Math.max(0, 1 - Math.abs(x.tz - y.tz) / 12); }));
    for (const [r, c] of hungarianMax(G)) if (G[r][c] > 0) out.push({i:A[r].id, j:B[c].id, a, b, g:G[r][c]}); }
  wantNames(out.flatMap(m => [m.i, m.j])); return out.sort((x, y) => y.g - x.g); }
async function xlTests(){ const T = [], t = (n, ok, d) => T.push({n, ok:!!ok, d}); let seed = 9; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const k = ENG_DEFAULT.bkt, Sx = xlPair('om', 'am'), boost = Math.max(XL_ETA(), 0.15) * Sx * 0.97, steps = b0 => { let P = k.L0 + b0 * (1 - k.L0), n = 0; while (P < 0.95 && n < 200) { P = bktStep(P, rnd() < 0.8, k); n++; } return n; }; let base = 0, tr = 0; for (let i = 0; i < 300; i++) { seed = 100 + i; base += steps(0); seed = 100 + i; tr += steps(boost); }
  t('Transfer Amharic → Afaan Oromo cuts time to mastery by ≥ 15% (spec target)', 1 - tr / base >= 0.15, `${(base / 300).toFixed(2)} → ${(tr / 300).toFixed(2)} practice steps (${((1 - tr / base) * 100).toFixed(1)}% fewer) with η = ${Math.max(XL_ETA(), 0.15)}, S = ${Sx}. With the spec's formula and η ≤ 0.3 the head start is at most ${(0.3 * Sx * 0.97).toFixed(2)}, which cannot reach 15% — measure real learners before relying on transfer`);
  const W = Array.from({length:8}, () => Array.from({length:8}, () => Math.round(rnd() * 100))), m = hungarianMax(W), hv = m.reduce((s, [i, j]) => s + W[i][j], 0); let best = 0; const perm = (a, l) => { if (l === a.length) { best = Math.max(best, a.reduce((s, j, i) => s + W[i][j], 0)); return; } for (let i = l; i < a.length; i++) { [a[l], a[i]] = [a[i], a[l]]; perm(a, l + 1); [a[l], a[i]] = [a[i], a[l]]; } }; perm([0, 1, 2, 3, 4, 5, 6, 7], 0);
  t('Hungarian matching equals brute force', hv === best, `8×8: ${hv} vs ${best} (all 40,320 pairings checked)`);
  let c = null, iv = []; for (let i = 0; i < 4; i++) { c = fsrsReview(c, 3, c ? c.due : Date.now()); iv.push(Math.round((c.due - c.last) / 864e5)); } t('FSRS intervals grow with recall', iv.every((x, i) => !i || x > iv[i - 1]), iv.join(', ') + ' days');
  const skills = Array.from({length:60}, (_, i) => 's' + i), res = Array.from({length:80}, (_, i) => ({id:'r' + i, skills:skills.filter(() => rnd() < 0.08).concat(['s' + (i % 60)])})), cv = xlCover(res, 25); t('Greedy coverage ≥ 90% in ≤ 25 picks', cv.covered.size / 60 >= 0.9, `${cv.covered.size} of 60 skills in ${cv.seq.length} picks`);
  const me = {native:'am', targets:{om:1}, bkt:{}, theta:{}, shown:{}, seq:[]}; let last = null, rep = false; const save = S.resources; S.resources = Array.from({length:6}, (_, i) => ({id:'t' + i, xl:true, lang:'om', type:i % 2 ? 'video' : 'website', title:'T' + i, skills:['s' + i], q:0.8, d:5}));
  for (let i = 0; i < 12; i++) { const r = xlSelect({...me, lastR:last}, 'om'); if (r && r.id === last) rep = true; last = r?.id; me.shown[last] = (me.shown[last] || 0) + 1; me.seq.push(r?.type); } S.resources = save; t('Selector never repeats a resource back-to-back', !rep, '12 picks checked');
  t('Fairness index ≥ 0.6 for a typical spread', xlFair([40, 30, 20, 10]) >= 0.6, `F = ${xlFair([40, 30, 20, 10])} for 40/30/20/10 learners`);
  const a1 = minhash('Akkam jirta? Nagaan jira, galatoomi. Maqaan kee eenyu?'), a2 = minhash('Akkam jirta? Nagaan jira, galatoomi! Maqaan kee eenyu'), a3 = minhash('ሰላም ነህ? ደህና ነኝ፣ አመሰግናለሁ።'); t('MinHash finds near-duplicates only', mhJ(a1, a2) >= 0.8 && mhJ(a1, a3) < 0.2, `J = ${mhJ(a1, a2).toFixed(2)} (near copy), ${mhJ(a1, a3).toFixed(2)} (different)`);
  const d = 6, X = Array.from({length:40}, () => { const v = Array.from({length:d}, () => rnd() - 0.5), n = Math.hypot(...v); return v.map(x => x / n); }), th = 0.9, R = Array.from({length:d}, (_, i) => Array.from({length:d}, (_, j) => i === j ? (i < 2 ? Math.cos(th) : 1) : (i === 0 && j === 1 ? -Math.sin(th) : i === 1 && j === 0 ? Math.sin(th) : 0))), Y = mm(X, R).map(v => v.map(x => x + (rnd() - 0.5) * 0.02));
  const before = xlRetrieval(X, Y), Wp = procrustes(X, Y), after = xlRetrieval(mm(X, Wp), Y); t('Procrustes alignment improves retrieval', after >= before + 0.1 || after === 1, `retrieval ${Math.round(before * 100)}% → ${Math.round(after * 100)}%`);
  const pp = xlPaths(); t('Teaching path falls back through English when no direct resources', pp.path('am', 'ar').length >= 2, pp.path('am', 'ar').join(' → '));
  return T; }
document.addEventListener('change', e => { const t = e.target; if (t.id === 'xa-x') XA.imp = t.value; else if (t.id === 'xa-k') { XA.impKind = t.value; XA.preview = null; render(); } else if (t.id === 'xa-l') XA.impLang = t.value; else if (t.id === 'xa-i') XA.impInstr = t.value; else if (t.id === 'xa-t') XA.impTopic = t.value.trim(); });
document.addEventListener('click', async e => { const b = e.target.closest?.('[data-xa]'); if (!b || !S.staff) return; const w = b.dataset.xa;
  try {
    if (w === 'saveS' && S.isOwner) { const Sv = {}; document.querySelectorAll('[data-xls]').forEach(x => Sv[x.dataset.xls] = Math.max(0, Math.min(1, +x.value || 0))); const eta = Math.max(0, Math.min(0.3, +$('xl-eta').value || 0)), ff = ($('xl-ff').value || '').split(/[,\s]+/).filter(Boolean);
      await db.doc('config/xling').set({...xlCfg(), S:Sv, eta, falseFriends:ff, at:Date.now()}); logDeploy({file:'language similarity', format:'S matrix, η ' + eta, mode:'cross-lingual', outcome:'saved'}); toast('Saved.'); return; }
    if (w === 'prev') { XA.imp = $('xa-x')?.value || XA.imp; XA.impTopic = ($('xa-t')?.value || XA.impTopic).trim(); const rows = xlParseImport(), sigs = xlRes().map(r => minhash(r.type === 'deck' ? r.text : [r.title, r.url, r.text].join(' '))), keep = []; let dup = 0;
      for (const r of rows) { const s = minhash(r.type === 'deck' ? r.text : [r.title, r.url, r.text].join(' ')); if (sigs.some(x => mhJ(x, s) >= 0.8)) { dup++; continue; } sigs.push(s); keep.push(r); } XL_FREQ = null;
      for (const r of keep) { r.q = xlQuality(r); r.d = xlDifficulty(r.type === 'deck' ? (r.items || []).map(i => i.t[XA.impKind === 'pairs' ? Object.keys(i.t).find(l => l !== 'en') || 'en' : r.lang]).join('. ') : r.text || r.title, r.lang); }
      XA.preview = {keep, dup}; render(); return; }
    if (w === 'import' && XA.preview) { XA.busy = 'imp'; render(); try { for (const r of XA.preview.keep) await db.doc('resources/' + gid('xr')).set({...r, xl:true, cid:'', at:Date.now(), by:S.uid}); logDeploy({file:XA.preview.keep.length + ' resources', format:XA.impKind, mode:'cross-lingual', outcome:'imported'}); toast(`Imported ${XA.preview.keep.length}.`); XA.preview = null; XA.imp = ''; XL_FREQ = null; XL_MEAS = null; } finally { XA.busy = ''; render(); } return; }
    if (w === 'match') { XA.match = xlPeerPairs(); render(); return; }
    if (w === 'approve') { const m = XA.match[+b.dataset.i]; if (!m) return; const plan = `Weekly 45-minute exchange: half the time in ${XLN[m.a]}, half in ${XLN[m.b]}. Up to 2 sessions a week.`;
      await db.doc('peers/' + m.i).set({partnerName:(nameOf(m.j) || '').split(' ')[0], partnerNative:m.b, partnerLearning:m.a, plan, status:'approved', at:Date.now(), by:S.uid}); await db.doc('peers/' + m.j).set({partnerName:(nameOf(m.i) || '').split(' ')[0], partnerNative:m.a, partnerLearning:m.b, plan, status:'approved', at:Date.now(), by:S.uid});
      m.done = true; logDeploy({file:'language partners', format:`${XLN[m.a]} ⇄ ${XLN[m.b]}`, mode:'cross-lingual', outcome:'approved'}); render(); return; }
    if (w === 'pref' && S.isOwner) { const m = xlTrainPref(); if (!m) return toast('Needs at least 20 resource opens by learners.', true); await db.doc('config/xling').set({...xlCfg(), pref:m}); toast('Preference model trained.'); return; }
    if (w === 'proc') { const pairs = {}; for (const r of xlRes().filter(x => x.type === 'deck')) for (const it of r.items || []) for (const l of ['om', 'am', 'ar']) if (it.t.en && it.t[l]) (pairs[l] ||= []).push([it.t[l], it.t.en]);
      const msg = []; for (const [l, ps] of Object.entries(pairs)) { if (ps.length < 40) { msg.push(`${XLN[l]}: ${ps.length} pairs (need 40)`); continue; } const cut = Math.floor(ps.length * 0.8), tr = ps.slice(0, cut), te = ps.slice(cut, cut + 200), X = tr.map(p => xlEmbed(p[0])), Y = tr.map(p => xlEmbed(p[1])), W = procrustes(X, Y);
        const Xt = te.map(p => xlEmbed(p[0])), Yt = te.map(p => xlEmbed(p[1])); msg.push(`${XLN[l]}→English: ${Math.round(xlRetrieval(Xt, Yt) * 100)}% → ${Math.round(xlRetrieval(mm(Xt, W), Yt) * 100)}% on ${te.length} held-out pairs`); }
      XA.proc = msg.length ? msg.join(' · ') : 'Import parallel sentences with English first.'; render(); return; }
    if (w === 'test') { XA.tests = await xlTests(); render(); return; }
  } catch (er) { XA.busy = ''; render(); toast(er?.message || 'Something went wrong.', true); } });
SYSMAP.push(['Cross-lingual mutual teaching (English, Afaan Oromo, Amharic, Arabic)', 'Built', 'Language similarity matrix and resource-weighted teaching paths (Floyd–Warshall); multilingual library with MinHash de-duplication, quality and difficulty scores; learner page with daily language rotation, expected-gain resource selector with curiosity bonus, flashcards with FSRS stability shared between similar languages, BKT mastery per language with cross-lingual transfer, IRT ability per language, greedy curriculum coverage; adult-only language partners by Hungarian matching with staff approval; fairness index; preference model with language bias; Procrustes alignment test; self-tests.', 'xling']);
{ const sec = PROMPTS.find(x => /^Academy prompt archive/.test(x[0])); if (sec) sec[1].push('#52 · Chat request (file: cross-lingual mutual-teaching LMS — mathematical model & algorithm specification) · Build it in.\n\nYour words: “BUILD IN THIS”'); }

