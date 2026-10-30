import { useState } from 'react';
import { useGameStore } from '../store/gameStore';
import { QUIZ, computeProfile, MBTI_TAG } from '../data/questionnaire';

// 开局问卷：逐步答题 -> 生成 MBTI 人物卡 -> 进入游戏
export function Questionnaire() {
  const beginGame = useGameStore((s) => s.beginGame);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});

  // 答完所有题：展示人物卡
  if (step >= QUIZ.length) {
    const profile = computeProfile(answers);
    const tag = MBTI_TAG[profile.mbti] ?? '无名小卒';
    return (
      <div className="quiz">
        <div className="quiz__card">
          <div className="quiz__title">人物卡生成完毕</div>
          <div className="quiz__mbti">{profile.mbti}</div>
          <div className="quiz__tag">{tag}</div>
          <ul className="quiz__hidden">
            <li>社交欲 {profile.hidden['社交欲'] ?? 0}</li>
            <li>计划性 {profile.hidden['计划性'] ?? 0}</li>
            <li>思辨 {profile.hidden['思辨'] ?? 0}</li>
          </ul>
          <button className="btn quiz__start" onClick={() => beginGame(profile)}>
            开始高中生活
          </button>
        </div>
      </div>
    );
  }

  const current = QUIZ[step];
  return (
    <div className="quiz">
      <div className="quiz__card">
        <div className="quiz__progress">第 {step + 1} / {QUIZ.length} 题</div>
        <div className="quiz__q">{current.q}</div>
        <div className="quiz__options">
          {current.options.map((opt, i) => (
            <button
              key={opt.label}
              className="btn quiz__option"
              onClick={() => {
                setAnswers((a) => ({ ...a, [current.id]: i }));
                setStep((s) => s + 1);
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
