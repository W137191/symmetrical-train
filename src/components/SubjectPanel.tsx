import { useGameStore } from '../store/gameStore';
import {
  SUBJECT_CATEGORY_LABEL, subjectTier, decayFeedback, subjectMasteryAvg,
} from '../data/subjects';

// 学科掌握度面板（遗忘曲线系统 UI 入口）：双维度条 + 层级 + 生锈灰尘 + 滞后惩罚文案 + 学习/复习
export function SubjectPanel() {
  const subjects = useGameStore((s) => s.subjects);
  const day = useGameStore((s) => s.timeState.day);
  const studySubject = useGameStore((s) => s.studySubject);

  const list = Object.values(subjects);
  const avg = subjectMasteryAvg(subjects);
  const rusty = list.filter((s) => day - s.lastStudiedDay >= 7).length;

  return (
    <section className="subj">
      <div className="subj__title">
        学科掌握度 · 遗忘曲线
        <span className="subj__summary">均掌握 {avg} · {rusty > 0 ? `⚠ ${rusty} 科已生锈` : '全科在线'}</span>
      </div>
      <p className="subj__hint">
        知识点（逻辑）忘得慢，答题模板（死记硬背）忘得快。连续 7 天不碰，书本就开始落灰。
      </p>

      <ul className="subj__list">
        {list.map((s) => {
          const idle = day - s.lastStudiedDay;
          const tier = subjectTier(s);
          const fb = decayFeedback(idle);
          const touchedToday = idle <= 0;
          return (
            <li key={s.subject} className={`subj__item${tier.dust ? ' subj__item--dust' : ''}`}>
              <div className="subj__head">
                <span className="subj__name">{s.subject}</span>
                <span className="subj__cat">{SUBJECT_CATEGORY_LABEL[s.category]}</span>
                <span className="subj__tier">{tier.label}</span>
              </div>

              <div className="subj__bars">
                <div className="subj__bar">
                  <span className="subj__bar-label">知识点</span>
                  <span className="subj__bar-track">
                    <span className="subj__bar-fill subj__bar-fill--k" style={{ width: `${s.knowledge}%` }} />
                  </span>
                </div>
                <div className="subj__bar">
                  <span className="subj__bar-label">模板</span>
                  <span className="subj__bar-track">
                    <span className="subj__bar-fill subj__bar-fill--t" style={{ width: `${s.template}%` }} />
                  </span>
                </div>
              </div>

              {fb && <div className="subj__feedback">已 {idle} 天没碰：{fb}</div>}
              {tier.dust && <div className="subj__dust" aria-hidden>✦ 积灰 ✦</div>}

              <div className="subj__actions">
                {touchedToday ? (
                  <span className="subj__done">今日已触碰</span>
                ) : (
                  <>
                    <button className="btn btn--xs" onClick={() => studySubject(s.subject, 'study')}>学习</button>
                    <button className="btn btn--xs btn--ghost" onClick={() => studySubject(s.subject, 'review')}>复习</button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
