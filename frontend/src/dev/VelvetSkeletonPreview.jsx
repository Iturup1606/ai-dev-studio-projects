import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import BattleSprite from '../components/BattleSprite';
import '../components/BattleScene.css';
import './VelvetSkeletonPreview.css';

const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

function Preview() {
  const busyRef = useRef(false);
  const [phase, setPhase] = useState('idle · мечи опущены');
  const [approaching, setApproaching] = useState(false);
  const [enemyHit, setEnemyHit] = useState(false);
  const [auto, setAuto] = useState(true);
  const [showBones, setShowBones] = useState(false);

  async function attack() {
    if (busyRef.current) return;
    busyRef.current = true;
    setEnemyHit(false);
    setApproaching(true);
    setPhase('подход · руки внизу');
    await wait(430);
    setPhase('короткий замах у цели');
    await wait(180);
    setPhase('двойной удар');
    setEnemyHit(true);
    await wait(160);
    setEnemyHit(false);
    setPhase('возврат в строй');
    await wait(480);
    setApproaching(false);
    setPhase('idle · мечи опущены');
    busyRef.current = false;
  }

  useEffect(() => {
    if (!auto) return undefined;
    const timer = window.setInterval(attack, 2400);
    return () => window.clearInterval(timer);
  }, [auto]);

  return (
    <main className="skeletal-preview">
      <section className="skeletal-preview__card">
        <p className="skeletal-preview__eyebrow">AGE OF BLOOD · VIDEO-MATCHED CUTOUT RIG</p>
        <h1>Velvet Hellblade</h1>
        <p className="skeletal-preview__hierarchy">root → body · shoulder → forearm → hand + sword</p>
        <p className="skeletal-preview__state">Состояние: {phase}</p>

        <div className={`skeletal-preview__arena${showBones ? ' skeletal-preview__arena--bones' : ''}`}>
          <div
            className={`battle-unit battle-unit--enemy skeletal-preview__unit${approaching ? ' battle-unit--approach' : ''}`}
            style={{ '--velvet-attack-duration': '1.25s' }}
          >
            <div className="battle-unit__sprite-wrap skeletal-preview__sprite-wrap">
              <div className="battle-unit__shadow" />
              <BattleSprite
                src="/images/heroes/battle-stance/velvet_hellblade_rig_v4/body.webp"
                alt="Velvet Hellblade skeletal model"
                isStance
                flip
              />
            </div>
          </div>

          <div className={`skeletal-preview__enemy${enemyHit ? ' skeletal-preview__enemy--hit' : ''}`}>
            <img src="/images/battle-arena/heroes/ba_arachnid/idle.webp" alt="Voidweaver Arachnid" />
          </div>
        </div>

        <div className="skeletal-preview__controls">
          <button type="button" onClick={attack}>Подойти и ударить</button>
          <label>
            <input type="checkbox" checked={auto} onChange={(event) => setAuto(event.target.checked)} />
            Автопоказ
          </label>
          <label>
            <input type="checkbox" checked={showBones} onChange={(event) => setShowBones(event.target.checked)} />
            Показать кости
          </label>
        </div>
      </section>
    </main>
  );
}

const rootElement = document.getElementById('root');
const root = window.__aobVelvetSkeletonRoot || createRoot(rootElement);
window.__aobVelvetSkeletonRoot = root;
root.render(<Preview />);
