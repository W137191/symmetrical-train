import { useGameStore } from '../store/gameStore';
import { TimeNode } from '../store/types';
import {
  SUBJECT_CATEGORY_LABEL, tierOf, bookWearOf, dustOf, rustText, WEAR_LABEL,
  PROGRESS_RULES, masteryAvgOf,
} from '../data/subjects';
import { WORKBOOK_DAY, TRACK_ASSIGN_DAY, canSelfStudy } from '../data/schedule';
import { BookIcon } from './BookIcon';

// 学科掌握度面板（遗忘曲线 + 阶段成长曲线 UI 入口）：标签化 + 书本磨损图标 + 生锈文字。
// 【一片空白】只属于高一新生开局；分班后面板显示各科成长阶段，熟练度继承高一成果、绝不清零。
export function SubjectPanel() {
  const subjects = useGameStore((s) => s.subjects);
  const progress = useGameStore((s) => s.subjectProgress);
  const track = useGameStore((s) => s.playerProfile.track);
  const day = useGameStore((s) => s.timeState.day);
  const studySubject = useGameStore((s) => s.studySubject);
  const node = useGameStore((s) => s.timeState.node);
  const studyOpen = canSelfStudy(node);   // 军训 / 跑操 / 就餐 / 熄灯等非学习时段禁止自主学习

  const list = Object.values(subjects);
  // 全科均势：取平均掌握度映射到一个主观层级标签（不展示数字）
  const avg = Math.round(list.reduce((a, s) => a + masteryAvgOf(s), 0) / list.length);
  const avgTier = tierOf(avg);
  const rusty = list.filter((s) => day - s.lastStudiedDay >= 7).length;
  const newTerm = day < WORKBOOK_DAY;      // 开学头几周：刚发下来的书，崭新且还带着油墨味
  const tracked = track !== '未分科' || day >= TRACK_ASSIGN_DAY; // 已分班 / 到了分班日

  return (
    <section className="subj">
      <div className="subj__title">
        学科掌握度 · 成长曲线
        <span className="subj__summary">{newTerm ? '新生起步 · ' : tracked ? `${track} · ` : ''}全科均势【{avgTier.label}】 · {rusty > 0 ? `⚠ ${rusty} 科已生锈` : '全科在线'}</span>
      </div>
      <p className="subj__hint">
        {newTerm
          ? '刚上高一，教科书才发下来，油墨味还没散。掌握度不显示数字，只看状态——从【一片空白】【略有耳闻】【一知半解】慢慢往上爬。'
          : tracked
            ? '分班了，高一啃下来的底子跟着你走：语数英继续加码，选科科目成长加速，没选的只维持合格考水平。熟练度绝不回退到新生起点。'
            : '掌握度不显示数字，只看状态。知识点（逻辑）忘得慢，答题模板（死记硬背）忘得快。连续 7 天不碰，书本就开始落灰、生锈。'}
      </p>

      <ul className="subj__list">
        {list.map((s) => {
          const idle = day - s.lastStudiedDay;
          const kTier = tierOf(s.knowledge);
          const tTier = tierOf(s.template);
          const p = progress[s.subject];
          // 从未学习/复习（lastStudiedDay<=0）= 刚发的新书，恒为"全新"，不提前出现卷边或红笔批注
          const wear = bookWearOf(s.knowledge, s.template, s.lastStudiedDay);
          const brandNew = s.lastStudiedDay <= 0 && wear === 'new';
          const dusty = dustOf(s.lastStudiedDay, day);
          const fb = rustText(s.subject, idle);
          const touchedToday = idle <= 0;
          const maintained = p?.stage === 'maintained';
          return (
            <li key={s.subject} className={`subj__item${dusty ? ' subj__item--dust' : ''}${maintained ? ' subj__item--maintained' : ''}`}>
              <div className="subj__head">
                <span className="subj__name">{s.subject}</span>
                <span className="subj__cat">{SUBJECT_CATEGORY_LABEL[s.category]}</span>
              </div>

              {p && p.stage !== 'freshman' && (
                <div className={`subj__stage subj__stage--${p.stage}`} title={p.note}>
                  {p.label}
                </div>
              )}

              <div className="subj__book">
                <BookIcon wear={wear} dusty={dusty} />
                <span className={`subj__wear-label${brandNew ? ' subj__wear-label--new' : ''}`}>
                  {dusty ? '蒙尘' : brandNew ? '崭新 · 油墨未干' : WEAR_LABEL[wear]}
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

              {maintained && <div className="subj__maintained-note">{PROGRESS_RULES.maintained.note}</div>}
              {fb && <div className="subj__feedback">{fb}</div>}
              {dusty && <div className="subj__dust" aria-hidden>✦ 蒙尘 · 遗忘曲线正在起作用 ✦</div>}

              <div className="subj__actions">
                {!studyOpen ? (
                  <span className="subj__done subj__done--blocked">
                    {node === TimeNode.MILITARY_TRAINING ? '军训期间不许偷学 · 先站军姿' : '现在不是学习的时候'}
                  </span>
                ) : touchedToday ? (
                  <span className="subj__done">今日已触碰</span>
                ) : (
                  <>
                    <button className="btn btn--xs" disabled={!studyOpen} onClick={() => studySubject(s.subject, 'study')}>
                      {maintained ? '翻两页（合格考）' : '学习'}
                    </button>
                    <button className="btn btn--xs btn--ghost" disabled={!studyOpen} onClick={() => studySubject(s.subject, 'review')}>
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
