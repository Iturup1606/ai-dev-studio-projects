import React, { useState } from 'react';
import { API_URL } from '../utils/api';
import { fmt } from '../app/gameUiShared';
import './AdminEconomyPanel.css';

const RESOURCE_LABELS = {
  gold: 'Золото', wood: 'Дерево', stone: 'Камень', iron: 'Железо',
  crystals: 'Алмазы', summonCards: 'Карты призыва', heroDust: 'Пыль героев',
};

async function adminRequest(path, key, body) {
  const response = await fetch(`${API_URL}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export default function AdminEconomyPanel() {
  const [adminKey, setAdminKey] = useState('');
  const [report, setReport] = useState(null);
  const [drill, setDrill] = useState(null);
  const [sampleSize, setSampleSize] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mailDraft, setMailDraft] = useState({
    type: 'news', title: '', body: '', expiresDays: 14,
    audience: { type: 'all', userIds: '' },
    rewards: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0, heroDust: 0 },
  });
  const [mailPreview, setMailPreview] = useState(null);
  const [mailResult, setMailResult] = useState(null);

  async function loadReport() {
    setBusy(true); setError('');
    try {
      const data = await adminRequest('/api/admin/economy/report', adminKey);
      setReport(data.report);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function runDrill() {
    setBusy(true); setError(''); setDrill(null);
    try {
      const data = await adminRequest('/api/admin/economy/season-drill', adminKey, { sampleSize });
      setDrill(data.result);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  function changeMailDraft(patch) {
    setMailDraft((current) => ({ ...current, ...patch }));
    setMailPreview(null); setMailResult(null);
  }

  function changeReward(key, value) {
    setMailDraft((current) => ({ ...current, rewards: { ...current.rewards, [key]: Math.max(0, Number(value) || 0) } }));
    setMailPreview(null); setMailResult(null);
  }

  async function previewMail() {
    setBusy(true); setError(''); setMailResult(null);
    try {
      const data = await adminRequest('/api/admin/mail/preview', adminKey, mailDraft);
      setMailPreview(data);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function sendMail() {
    if (!mailPreview) return;
    setBusy(true); setError('');
    try {
      const data = await adminRequest('/api/admin/mail/send', adminKey, {
        draft: mailPreview.draft,
        previewToken: mailPreview.previewToken,
      });
      setMailResult(data.result); setMailPreview(null);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  const resources = report ? Object.keys(report.economy.balances) : [];
  return (
    <main className="admin-economy">
      <header className="admin-economy__head">
        <div><span className="admin-economy__eyebrow">AGE OF BLOOD · ADMIN</span><h1>Экономика сезона</h1></div>
        <span className={`admin-economy__status ${report?.syntheticGate?.passed ? 'is-ok' : ''}`}>
          {report ? (report.syntheticGate.passed ? 'Баланс-гейт: PASS' : 'Баланс-гейт: FAIL') : 'Ожидание отчёта'}
        </span>
      </header>

      <section className="admin-economy__auth">
        <label>Admin API key<input type="password" value={adminKey} onChange={(e) => setAdminKey(e.target.value)} autoComplete="off" /></label>
        <button type="button" disabled={busy || !adminKey} onClick={loadReport}>Обновить отчёт</button>
      </section>
      {error && <p className="admin-economy__error">{error}</p>}

      {report && (
        <>
          <section className="admin-economy__cards">
            <article><span>Игроков</span><strong>{report.players}</strong></article>
            <article><span>Медианный герой</span><strong>{report.progression.medianLeadHeroLevel}</strong></article>
            <article><span>Телеметрия</span><strong>{report.economy.telemetryPlayers}/{report.players}</strong></article>
            <article className={report.anomalies.total ? 'is-danger' : 'is-ok'}><span>Аномалии</span><strong>{report.anomalies.total}</strong></article>
          </section>

          <section className="admin-economy__panel">
            <h2>Потоки ресурсов</h2>
            <div className="admin-economy__table-wrap"><table><thead><tr><th>Ресурс</th><th>Баланс</th><th>Источники</th><th>Расходы</th><th>Net</th></tr></thead>
              <tbody>{resources.map((key) => <tr key={key}><td>{RESOURCE_LABELS[key] || key}</td><td>{fmt(report.economy.balances[key])}</td><td className="is-positive">+{fmt(report.economy.sources[key])}</td><td className="is-negative">−{fmt(report.economy.sinks[key])}</td><td>{fmt(report.economy.net[key])}</td></tr>)}</tbody>
            </table></div>
          </section>

          <section className="admin-economy__split">
            <article className="admin-economy__panel"><h2>PvP-лиги</h2>{Object.entries(report.progression.pvpTiers).map(([tier, count]) => <div className="admin-economy__metric" key={tier}><span>{tier}</span><b>{count}</b></div>)}</article>
            <article className="admin-economy__panel"><h2>Синтетический контроль</h2>{report.syntheticGate.gates.map((gate) => <div className="admin-economy__metric" key={gate.id}><span>{gate.label}</span><b className={gate.pass ? 'is-positive' : 'is-negative'}>{gate.value} · {gate.pass ? 'PASS' : 'FAIL'}</b></div>)}</article>
          </section>

          <section className="admin-economy__panel"><h2>Первые 60 минут</h2>{report.firstSessionGate.gates.map((gate) => <div className="admin-economy__metric" key={gate.id}><span>{gate.label}</span><b className={gate.pass ? 'is-positive' : 'is-negative'}>{gate.value} · {gate.pass ? 'PASS' : 'FAIL'}</b></div>)}</section>

          <section className="admin-economy__panel admin-retention">
            <div className="admin-mail__heading"><div><h2>Удержание и воронка</h2><p>Профильная аналитика: переживает перезапуск сервера и не показывается игрокам.</p></div><span className="admin-economy__status">{report.retention.players} профилей</span></div>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>Обучение завершили</span><strong>{report.retention.funnel.tutorialCompleted}</strong></article>
              <article><span>Первый бой</span><strong>{report.retention.funnel.firstBattle}</strong></article>
              <article><span>Покупатели</span><strong>{report.retention.funnel.purchasers}</strong></article>
              <article><span>Пропустили обучение</span><strong>{report.retention.funnel.tutorialSkipped}</strong></article>
            </div>
            <div className="admin-economy__split">
              <article><h3>Возврат игроков</h3>{Object.entries(report.retention.retention).map(([day, value]) => <div className="admin-economy__metric" key={day}><span>{day.toUpperCase()} · {value.retained}/{value.eligible}</span><b>{value.pct}%</b></div>)}</article>
              <article><h3>Критические потери</h3>{report.retention.funnel.dropoffs.map((row) => <div className="admin-economy__metric" key={`${row.from}-${row.to}`}><span>{row.from} → {row.to}</span><b className={row.lossPct > 50 ? 'is-negative' : ''}>−{row.lost} · {row.lossPct}%</b></div>)}</article>
            </div>
          </section>
        </>
      )}

      <section className="admin-economy__panel admin-economy__drill">
        <div><h2>Репетиция сезонного сброса</h2><p>Только копии профилей. Живые данные и хранилище не изменяются.</p></div>
        <label>Профилей<input type="number" min="1" max="50" value={sampleSize} onChange={(e) => setSampleSize(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} /></label>
        <button type="button" disabled={busy || !adminKey} onClick={runDrill}>Запустить copy-only drill</button>
        {drill && <div className={`admin-economy__drill-result ${drill.passed ? 'is-ok' : 'is-danger'}`}><strong>{drill.passed ? 'PASS' : 'FAIL'}</strong><span>Проверено {drill.tested}/{drill.requested}</span><span>Live mutation: {String(drill.liveDataMutated)}</span><span>{drill.fromSeasonId} → {drill.toSeasonId}</span></div>}
      </section>

      <section className="admin-economy__panel admin-mail">
        <div className="admin-mail__heading">
          <div><h2>Рассылки в игровую почту</h2><p>Сначала рассчитайте получателей и общий объём наград. После любого изменения нужен новый расчёт.</p></div>
          <span className="admin-economy__status">Двухэтапная отправка</span>
        </div>

        <div className="admin-mail__form">
          <label>Тип письма
            <select value={mailDraft.type} onChange={(e) => {
              const type = e.target.value;
              changeMailDraft({ type, rewards: type === 'news' ? Object.fromEntries(Object.keys(mailDraft.rewards).map((key) => [key, 0])) : mailDraft.rewards });
            }}>
              <option value="news">Новости</option><option value="gift">Подарок</option>
              <option value="compensation">Компенсация</option><option value="system">Системное</option>
            </select>
          </label>
          <label>Получатели
            <select value={mailDraft.audience.type} onChange={(e) => changeMailDraft({ audience: { ...mailDraft.audience, type: e.target.value } })}>
              <option value="all">Все игроки</option><option value="active_30d">Активные за 30 дней</option><option value="user_ids">По ID игроков</option>
            </select>
          </label>
          <label>Срок, дней<input type="number" min="1" max="30" value={mailDraft.expiresDays} onChange={(e) => changeMailDraft({ expiresDays: e.target.value })} /></label>
        </div>
        {mailDraft.audience.type === 'user_ids' && (
          <label>ID игроков через запятую<textarea rows="2" value={mailDraft.audience.userIds} onChange={(e) => changeMailDraft({ audience: { ...mailDraft.audience, userIds: e.target.value } })} /></label>
        )}
        <label>Заголовок<input maxLength="80" value={mailDraft.title} onChange={(e) => changeMailDraft({ title: e.target.value })} /></label>
        <label>Текст письма<textarea rows="4" maxLength="2000" value={mailDraft.body} onChange={(e) => changeMailDraft({ body: e.target.value })} /></label>

        <div className="admin-mail__rewards">
          <h3>Награда одному игроку</h3>
          {Object.keys(mailDraft.rewards).map((key) => (
            <label key={key}>{RESOURCE_LABELS[key] || key}<input type="number" min="0" disabled={mailDraft.type === 'news'} value={mailDraft.rewards[key]} onChange={(e) => changeReward(key, e.target.value)} /></label>
          ))}
        </div>

        <button type="button" disabled={busy || !adminKey || !mailDraft.title || !mailDraft.body} onClick={previewMail}>Рассчитать рассылку</button>

        {mailPreview && (
          <div className="admin-mail__preview">
            <strong>Получателей: {mailPreview.preview.recipientCount}</strong>
            <div>{Object.entries(mailPreview.preview.rewardTotals || {}).length
              ? Object.entries(mailPreview.preview.rewardTotals).map(([key, amount]) => <span key={key}>{RESOURCE_LABELS[key] || key}: {fmt(amount)}</span>)
              : <span>Без награды</span>}</div>
            <small>Подтверждение действует 10 минут. Рассылка сразу появится в ящиках игроков.</small>
            <button type="button" className="admin-mail__send" disabled={busy} onClick={sendMail}>Подтвердить и отправить</button>
          </div>
        )}
        {mailResult && <div className="admin-mail__success"><strong>Рассылка отправлена</strong><span>Доставлено: {mailResult.delivered}</span>{mailResult.alreadyDelivered > 0 && <span>Уже было доставлено: {mailResult.alreadyDelivered}</span>}<span>ID: {mailResult.campaignId}</span></div>}
      </section>
    </main>
  );
}
