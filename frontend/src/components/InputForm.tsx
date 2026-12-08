import { Beer, Coffee, MapPin, Plus, SearchX, Star, Utensils, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { BRAND } from '../brand'
import {
  AGE_OPTIONS,
  MAX_PARTICIPANTS,
  MIN_PARTICIPANTS,
  PARTICIPANT_COLORS,
  PURPOSE_OPTIONS,
} from '../constants'
import { seoulNowInput } from '../meeting'
import type { AgeGroup, Purpose } from '../types'
import type { FieldErrors, FormParticipant } from '../validate'
import LoadingWalk from './LoadingWalk'
import PlaceAutocomplete from './PlaceAutocomplete'
import StateMessage from './StateMessage'
import Stepper from './Stepper'

interface Props {
  participants: FormParticipant[]
  purpose: Purpose
  /** 약속 시간 (서울 시각, 'YYYY-MM-DDTHH:mm') */
  meetingTime: string
  meetingError: string | null
  errors: FieldErrors
  loading: boolean
  submitError: string | null
  onChangeParticipant: (key: number, patch: Partial<FormParticipant>) => void
  onAdd: (friend?: Pick<FormParticipant, 'friendId' | 'name' | 'origin'>) => void
  onRemove: (key: number) => void
  onPurpose: (purpose: Purpose) => void
  onMeetingTime: (value: string) => void
  onSubmit: () => void
}

const PURPOSE_ICONS: Record<Purpose, LucideIcon> = { meal: Utensils, cafe: Coffee, drink: Beer }

/** 이름 첫 글자 (비었으면 순번) */
const initialOf = (name: string, i: number) => [...name.trim()][0] ?? String(i + 1)

export default function InputForm(props: Props) {
  const { participants, purpose, meetingTime, meetingError, errors, loading, submitError } = props
  type Friend = Pick<FormParticipant, 'name' | 'origin'> & { id: string }
  const [friends, setFriends] = useState<Friend[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('meetpick.friends') ?? '[]')
      return Array.isArray(saved) ? saved.filter(f => f?.id && typeof f.name === 'string' && f.origin && Number.isFinite(f.origin.lat) && Number.isFinite(f.origin.lng)) : []
    } catch { return [] }
  })
  const [saveError, setSaveError] = useState('')
  function persist(list: Friend[]) {
    try {
      localStorage.setItem('meetpick.friends', JSON.stringify(list))
      setFriends(list)
      setSaveError('')
      return true
    } catch { setSaveError('이 브라우저에 즐겨찾기를 저장할 수 없어요.'); return false }
  }
  const count = participants.length

  const emptySlot = participants.find(person =>
    !person.origin && !person.friendId && /^참여자 \d+$/.test(person.name) )
  function alreadyIncluded(friend: Friend) {
    return participants.some(person => person.friendId === friend.id || (person.name.trim() === friend.name &&
      person.origin?.lat === friend.origin?.lat && person.origin?.lng === friend.origin?.lng))
  }
  function includeFriend(friend: Friend) {
    if (alreadyIncluded(friend)) return
    const details = { friendId: friend.id, name: friend.name, origin: friend.origin }
    if (emptySlot) props.onChangeParticipant(emptySlot.key, details)
    else props.onAdd(details)
  }

  const peopleReady = participants.every((p) => p.name.trim() && p.origin)
  const ready = peopleReady && !!meetingTime
  const step = !peopleReady ? 1 : !meetingTime ? 2 : 3
  const missing = !peopleReady
    ? participants.some((p) => !p.origin)
      ? '모든 참여자의 출발지를 선택하면 추천을 받을 수 있어요'
      : '모든 참여자의 이름을 입력해 주세요'
    : !meetingTime
      ? '약속 시간을 입력해 주세요'
      : null

  if (loading) return <LoadingWalk />

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) props.onSubmit()
      }}
      noValidate
    >
      <header className="panel-header">
        <h1>{BRAND.slogan}</h1>
        <p>{BRAND.tagline}</p>
      </header>

      <Stepper current={step} />

      <section aria-label="참여자">
        <div className="section-title">
          <h2>참여자 <span className="count-badge">{count}/{MAX_PARTICIPANTS}</span></h2>
        </div>

        <details className="friend-picker">
          <summary><Star size={16} aria-hidden="true" /> 저장한 친구 불러오기 ({friends.length})</summary>
          {friends.length === 0 && <p>참여자의 이름과 출발지를 입력한 뒤 ‘즐겨찾기에 저장’을 누르면 다음 모임에서 선택할 수 있어요.</p>}
          {friends.map(friend => {
            const included = alreadyIncluded(friend)
            return <div className="friend-entry" key={friend.id}>
              <span><strong>{friend.name}</strong><small>{friend.origin?.name}</small></span>
              <button type="button" className="btn ghost" disabled={included || (!emptySlot && count >= MAX_PARTICIPANTS)}
                onClick={() => includeFriend(friend)}>{included ? '참여 중' : '추가'}</button>
              <button type="button" className="btn icon" aria-label={friend.name + ' 즐겨찾기 삭제'} onClick={() => {
                if (persist(friends.filter(item => item.id !== friend.id)))
                  participants.filter(person => person.friendId === friend.id).forEach(person => props.onChangeParticipant(person.key, {friendId: undefined}))
              }}>삭제</button>
            </div>
          })}
        </details>
        {saveError && <p role="alert">{saveError}</p>}

        {participants.map((p, i) => {
          const saved = friends.find(friend => friend.id === p.friendId)
          const unchanged = saved && saved.name === p.name.trim() && saved.origin?.name === p.origin?.name
            && saved.origin?.lat === p.origin?.lat && saved.origin?.lng === p.origin?.lng && saved.origin?.address === p.origin?.address
          const err = errors[p.key]
          const color = PARTICIPANT_COLORS[i]
          return (
            <div className="participant-card" key={p.key}>
              <div className="card-head">
                <span className="avatar" style={{ background: color }} aria-hidden="true">{initialOf(p.name, i)}</span>
                <strong>참여자 {i + 1}</strong>
                <button
                  type="button"
                  className="btn icon"
                  aria-label={`참여자 ${i + 1} 삭제`}
                  onClick={() => props.onRemove(p.key)}
                  disabled={count <= MIN_PARTICIPANTS}
                >
                  삭제
                </button>
              </div>

              <div className="row">
                <label className="field grow">
                  <span>이름</span>
                  <input
                    type="text"
                    maxLength={20}
                    value={p.name}
                    className={err?.name ? 'invalid' : ''}
                    onChange={(e) => props.onChangeParticipant(p.key, { name: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span>연령대</span>
                  <select
                    value={p.age}
                    onChange={(e) => props.onChangeParticipant(p.key, { age: e.target.value as AgeGroup })}
                  >
                    {AGE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="row transport-field">
                <label className="field">이동수단
                  <select value={p.transport ?? 'transit'} onChange={e => props.onChangeParticipant(p.key, {transport: e.target.value === 'car' ? 'car' : 'transit'})}>
                    <option value="transit">대중교통</option><option value="car">자동차</option>
                  </select>
                </label>
              </div>

              {err?.name && <p className="field-error">{err.name}</p>}

              <div className="field">
                <label htmlFor={`origin-${p.key}`}>출발지</label>
                <div className="with-icon">
                  <MapPin className="field-icon" size={18} strokeWidth={2.2} style={{ color }} aria-hidden="true" />
                  <PlaceAutocomplete
                    id={`origin-${p.key}`}
                    value={p.origin}
                    hasError={!!err?.origin}
                    onChange={(hit) => props.onChangeParticipant(p.key, { origin: hit })}
                  />
                </div>
                <button type="button" className="btn ghost save-friend" disabled={!p.name.trim() || !p.origin || !!unchanged} onClick={() => {
                  const id = saved?.id ?? String(Date.now())
                  if (persist([...friends.filter(friend => friend.id !== id), { id, name: p.name.trim(), origin: p.origin }]))
                    props.onChangeParticipant(p.key, {friendId: id})
                }}><Star size={14} aria-hidden="true" />{unchanged ? `${p.name} · ${p.origin?.name} 저장됨` : saved ? '즐겨찾기 변경 저장' : '즐겨찾기에 저장'}</button>
                {err?.origin && <p className="field-error">{err.origin}</p>}
              </div>
            </div>
          )
        })}

        <button type="button" className="add-card" onClick={() => props.onAdd()} disabled={count >= MAX_PARTICIPANTS}>
          <Plus size={18} strokeWidth={2.4} aria-hidden="true" />
          {count >= MAX_PARTICIPANTS ? `최대 ${MAX_PARTICIPANTS}명까지 추가할 수 있어요` : '참여자 추가'}
        </button>
      </section>

      <section aria-label="모임 조건">
        <div className="section-title">
          <h2>모임 목적</h2>
        </div>
        <div className="purpose-chips" role="radiogroup" aria-label="모임 목적">
          {PURPOSE_OPTIONS.map((o) => {
            const Icon = PURPOSE_ICONS[o.value]
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={purpose === o.value}
                className={`purpose-chip${purpose === o.value ? ' active' : ''}`}
                onClick={() => props.onPurpose(o.value)}
              >
                <Icon size={26} strokeWidth={2} aria-hidden="true" />
                <span>{o.label}</span>
              </button>
            )
          })}
        </div>
        <div className="rank-basis">
          <div className="rank-basis-title"><strong>지역 순위 산정 기준</strong><span className="basis-mode">대중교통</span></div>
          <small>모든 참여자의 대중교통 이동시간으로 지역 순위를 계산해요.</small>
        </div>

        <div className="field meeting">
          <label htmlFor="meeting-time">약속 시간</label>
          <input
            id="meeting-time"
            type="datetime-local"
            value={meetingTime}
            min={seoulNowInput()}
            className={meetingError ? 'invalid' : ''}
            onChange={(e) => props.onMeetingTime(e.target.value)}
          />
          <small className="hint">이 시각에 도착하는 기준으로 이동시간과 출발 시각을 계산해요. (기본: 다음 토요일 오후 6시)</small>
          {meetingError && <p className="field-error">{meetingError}</p>}
        </div>
      </section>

      {submitError && (
        <StateMessage Icon={SearchX} tone="error" title="앗, 추천을 가져오지 못했어요" role="alert">
          {submitError}
        </StateMessage>
      )}

      <div className="submit-bar">
        {missing && <p className="submit-hint">{missing}</p>}
        <button type="submit" className="btn primary block" disabled={!ready}>
          추천 받기
        </button>
      </div>
    </form>
  )
}
