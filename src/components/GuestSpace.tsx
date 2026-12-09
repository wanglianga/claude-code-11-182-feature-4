import { useEffect, useState } from 'react';
import { useLang } from '../state/store';
import { HELP_ARTICLE_TITLES, playLocalTone } from '../lib/cleansing';
import { loadFavorites, loadTasks, seedPriorGuest } from '../data/guest';
import type { FavoriteItem, GuestTask } from '../types';

/** 演示数据的固定标记，便于人工与自动化识别这是模拟的上一位顾客内容。 */
const DEMO_MARKER = 'DEMO-PRIOR-GUEST';

/**
 * 上一位顾客的本机内容演示区：收藏说明与旧任务。
 * - 收藏条目可与帮助页同名（★ 标记）；
 * - 旧任务的语音为 WebAudio 本地合成，无任何外部资源请求；
 * - 换客清理后本组件不再挂载，且底层 localStorage 键已被白名单式清除。
 */
export default function GuestSpace() {
  const { t } = useLang();
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [tasks, setTasks] = useState<GuestTask[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const reload = () => {
    setFavorites(loadFavorites());
    setTasks(loadTasks());
  };

  useEffect(reload, []);

  const onPlay = async (task: GuestTask) => {
    setPlayingId(task.id);
    try {
      await playLocalTone(task.toneHz);
    } finally {
      window.setTimeout(() => setPlayingId((cur) => (cur === task.id ? null : cur)), 360);
    }
  };

  const loadDemo = () => {
    seedPriorGuest(DEMO_MARKER);
    reload();
  };

  return (
    <section className="card guest-space" data-testid="guest-space">
      <h2 className="section-title">
        <span className="num" aria-hidden="true">★</span>
        {t('guest.space.title')}
      </h2>
      <p className="small muted" data-testid="guest-same-name-hint">{t('guest.sameNameHint')}</p>

      {favorites.length === 0 && tasks.length === 0 && (
        <button type="button" className="btn btn-outline" style={{ minHeight: 44, marginTop: 8 }} data-testid="guest-demo-seed" onClick={loadDemo}>
          ＋ {t('guest.demoSeed')}
        </button>
      )}

      {favorites.length > 0 && (
        <>
          <h3 className="subsection-title" data-testid="guest-favorites-title">{t('guest.favorites')}</h3>
          <ul className="fav-list" data-testid="guest-favorites">
            {favorites.map((fav) => {
              const sameName = (HELP_ARTICLE_TITLES as readonly string[]).includes(fav.title);
              return (
                <li key={fav.id} className="fav-item" data-testid={`fav-${fav.id}`} data-same-name={sameName}>
                  <div className="fav-head">
                    {sameName && <span className="same-name-star" aria-hidden="true">★</span>}
                    <span className="fav-title" data-testid={`fav-title-${fav.id}`}>{fav.title}</span>
                  </div>
                  <p className="fav-note small" data-testid={`fav-note-${fav.id}`}>
                    <span className="muted">{t('guest.privateNote')}：</span>
                    {fav.note}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {tasks.length > 0 && (
        <>
          <h3 className="subsection-title" data-testid="guest-tasks-title">{t('guest.tasks')}</h3>
          <ul className="task-list" data-testid="guest-tasks">
            {tasks.map((task) => (
              <li key={task.id} className="task-item" data-testid={`task-${task.id}`}>
                <div className="fav-title" data-testid={`task-title-${task.id}`}>{task.title}</div>
                <p className="small task-transcript" data-testid={`task-transcript-${task.id}`}>{task.transcript}</p>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ minHeight: 40, marginTop: 6 }}
                  data-testid={`task-play-${task.id}`}
                  aria-busy={playingId === task.id}
                  onClick={() => void onPlay(task)}
                >
                  {playingId === task.id ? t('guest.playing') : `🔊 ${t('guest.playTone')}`}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
