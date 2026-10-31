import { useGameStore } from '../store/gameStore';
import {
  SUBJECT_CATEGORY_LABEL, tierOf, bookWearOf, dustOf, rustText, WEAR_LABEL,
} from '../data/subjects';
import { BookIcon } from './BookIcon';

// 学科掌握度面板（遗忘曲线系统 UI 入口）：废除百分比进度条，改为"标签化 + 书本磨损图标 + 生锈文字"。
export function SubjectPanel() {
  const subjects = useGameStore((s) => s.subjects);
  const day = useGameStore((s) => s.timeState.day);
  const studySubject = useGameStore((s) => s.studySubject);

  const list = Object.values(subjects);
  // 全科均势：取平均掌握度映射到一个主观层级标签（不展示数字）
  const avg = Math.round(list.reduce((a, s) => a + (s.knowledge * 0.4 + s.template * 0.6), 0) / list.length);
  const avgTier = tierOf(avg);
  const rusty = list.filter((s) => day - s.lastStudiedDay >= 7).length;

  return (
    <section className="subj">
      <div className="subj__title">
        学科掌握度 · 遗忘曲线
        <span className="subj__summary">全科均势【{avgTier.label}】 · {rusty > 0 ? `⚠ ${rusty} 科已生锈` : '全科在线'}</span>
      </div>
      <p className="subj__hint">
        掌握度不显示数字，只看状态。知识点（逻辑）忘得慢，答题模板（死记硬背）忘得快。连续 7 天不碰，书本就开始落灰、生锈。
      </p>

      <ul className="subj__list">
        {list.map((s) => {
          const idle = day - s.lastStudiedDay;
          const kTier = tierOf(s.knowledge);
          const tTier = tierOf(s.template);
          const wear = bookWearOf(s.knowledge, s.template);
          const dusty = dustOf(s.lastStudiedDay, day);
          const fb = rustText(s.subject, idle);
          const touchedToday = idle <= 0;
          return (
            <li key={s.subject} className={`subj__item${dusty ? ' subj__item--dust' : ''}`}>
              <div className="subj__head">
                <span className="subj__name">{s.subject}</span>
                <span className="subj__cat">{SUBJECT_CATEGORY_LABEL[s.category]}</span>
              </div>

              <div className="subj__book">
                <BookIcon wear={wear} dusty={dusty} />
                <span className="subj__wear-label">
                  {dusty ? '蒙尘' : WEAR_LABEL[wear]}
                </span>
              </div>

              <div className="subj__tiers">
                <div className="subj__tier">
                  <span className="subj__tier-label">知识点</span>
                  <span className={`subj__tier-badge subj__tier-badge--${kTier.key}`}>【{kTier.label}】</span>
                </div>
                <div className="subj__tier">
                  <span className="subj__tier-label">答题模板</span>
                  <span className={`subj__tier-badge subj__tier-badge--${tTier.key}`}>【{tTier.label}】</span>
                </div>
              </div>

              {fb && <div className="subj__feedback">{fb}</div>}
              {dusty && <div className="subj__dust" aria-hidden>✦ 蒙尘 · 遗忘曲线正在起作用 ✦</div>}

              <div className="subj__actions">
                {touchedToday ? (
                  <span className="subj__done">今日已触碰</span>
                ) : (
                  <>
                    <button className="btn btn--xs" onClick={() => studySubject(s.subject, 'study')}>学习</button>
                    <button className="btn btn--xs btn--ghost" onClick={() => studySubject(s.subject, 'review')}>
                      擦拭生锈（复习）
                    </button>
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
