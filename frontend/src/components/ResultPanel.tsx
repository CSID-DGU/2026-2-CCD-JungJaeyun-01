import { ArrowRight, Compass, Beer, Clock, Coffee, Crown, MapPinOff, Scale, Star, TriangleAlert, TrendingUp, Utensils } from 'lucide-react'
import { placeKind } from '../categoryKind'
import { PARTICIPANT_COLORS, PURPOSE_OPTIONS } from '../constants'
import type { RouteSelection, SegmentFocus } from '../map/types'
import { routeKey, type RouteEntries, type RouteEntry } from '../routes'
import type { ParticipantTravel, Place, RecommendResponse, Region, Route } from '../types'
import { kakaoPlaceUrl } from '../links'
import { legColor } from '../map/geometry'
import { fitMinutes, lineLabel } from '../routeFormat'
import RouteTimeline, { LineBadge, type TimelinePlay } from './RouteTimeline'
import ShareBar from './ShareBar'
import { FairnessBadge, PicksBanner, PlaceScoreExplain, RegionScoreExplain } from './ScoreExplain'
import StateMessage from './StateMessage'

import type { FormParticipant } from '../validate'
import { fmtClock, fmtDay } from '../meeting'
import DriveDetail from './DriveDetail'

const neighborhoods: Record<string, string> = {
  경복궁역: '서촌', 독립문역: '독립문·영천시장', 신당역: '신당동', 문래역: '문래동',
  한강진역: '한남동', 녹사평역: '경리단길', 선유도역: '양평동·선유도', 신용산역: '용리단길',
}

interface Props {
  people: FormParticipant[]
  swapRoute: (index: number) => void
  data: RecommendResponse
  selectedRegion: number
  selectedPlaceId: string | null
  routeSelection: RouteSelection
  routes: RouteEntries
  /** 참여자 순서대로의 출발지 이름·주소 (타임라인의 출발지 줄) */
  origins: { name: string; address: string }[]
  /** 지도에서 경로 그리기가 시작된 시점 (타임라인 등장 모션을 맞춘다). 키는 routeKey */
  plays: Record<string, TimelinePlay>
  segmentFocus: SegmentFocus | null
  onSelectRegion: (index: number) => void
  onSelectPlace: (id: string | null) => void
  onSelectRoute: (selection: RouteSelection) => void
  onFocusSegment: (participant: number, segment: number | null) => void
  /** "실제 경로 불러오기" 버튼 */
  onLoadRoute: (participant: number) => void
  onBack: () => void
  /** "실시간 도착정보 활성화" 버튼으로 켠 실시간 모드 */
  liveMode: boolean
  onToggleLive: () => void
  /** 공유 메시지 본문·다시 보기 주소·로그인 여부 */
  share: { text: string; url: string; loggedIn: boolean }
}

const fmt = (n: number) => Math.round(n).toString()

/** "음식점 > 한식 > 육류,고기" → "한식 · 육류,고기" */
function shortCategory(category: string): string {
  const parts = category.split(' > ').slice(1)
  return (parts.length ? parts : [category]).slice(0, 2).join(' · ')
}

/** 추정 경로(지하철 그래프)를 구간별 배지로 간단히 보여준다. 시각이 없어서 타임라인 대신 쓴다. */
function EstimateFlow({ route, color }: { route: Route; color: string }) {
  return (
    <ol className="tl-flow" aria-label="추정 경로 구간">
      {route.segments.map((seg, i) => (
        <li key={i}>
          {seg.mode === 'WALK' ? (
            <span className="flow-walk"><span aria-hidden="true">🚶</span><small>{Math.max(1, Math.round(seg.minutes))}분</small></span>
          ) : (
            <LineBadge seg={seg} fallbackColor={color} />
          )}
        </li>
      ))}
    </ol>
  )
}

/** 네이버·구글 지도처럼 구간 시간 비율로 쪼갠 막대. 도보=회색, 지하철=호선 색, 버스=종류별 색. 추정은 점선 + "추정". */
function SegmentBar({ route, widthPct }: { route: Route; widthPct: number }) {
  const estimated = route.source === 'estimate'
  const fitted = fitMinutes(route) // 합 = 경로 상세의 총 소요시간
  return (
    <span className={`seg-bar${estimated ? ' estimated' : ''}`} style={{ width: `${widthPct}%` }} role="img"
      aria-label={route.segments.map((s, i) => `${s.mode === 'WALK' ? '도보' : lineLabel(s)} ${fitted[i]}분`).join(', ')}>
      {route.segments.map((s, i) => {
        const mins = `${fitted[i]}분`
        const name = s.mode === 'WALK' ? '도보' : lineLabel(s)
        const walk = s.mode === 'WALK'
        return (
          <span key={i} className={`seg-part ${walk ? 'walk' : ''}`} title={`${name} ${mins}`}
            style={{ flexGrow: fitted[i], background: walk ? 'var(--walk-gray)' : legColor(s, '#888'), color: walk ? '#333' : (s.lineTextColor ?? '#fff') }}>
            <span className="seg-full">{name} {mins}</span>
            <span className="seg-short">{mins}</span>
          </span>
        )
      })}
      {estimated && <em className="seg-est">추정</em>}
    </span>
  )
}

/** 참여자 이동시간으로 화면에 보이는 값: 경로 상세를 불러왔으면 그 실제 소요시간, 아니면 2단계 값 */
function shownMinutes(p: ParticipantTravel, entry: RouteEntry | undefined): number {
  return entry?.status === 'ok' && entry.route.source !== 'estimate' ? entry.route.totalMinutes : p.minutes
}

interface DetailProps {
  entry: RouteEntry | undefined
  travel: ParticipantTravel
  index: number
  color: string
  origin: { name: string; address: string }
  destinationName: string
  meetingTime: string
  play: TimelinePlay | undefined
  segmentFocus: SegmentFocus | null
  onFocusSegment: (participant: number, segment: number | null) => void
  onLoadRoute: (participant: number) => void
  liveMode: boolean
}

/** 참여자 행을 펼쳤을 때의 내용: 안내(추정) / 불러오는 중 / 오류 / 타임라인 */
function RouteDetail({ entry, travel, index, color, origin, destinationName, meetingTime, play, segmentFocus, onFocusSegment, onLoadRoute, liveMode }: DetailProps) {
  const loadButton = (label: string) => (
    <button type="button" className="btn ghost load-route" onClick={() => onLoadRoute(index)}>{label}</button>
  )
  if (!entry) {
    if (!travel.is_estimated) return null // 곧 자동으로 불러온다
    // 1단계 추정값만 있는 참여자: 실제 경로를 아직 조회하지 않았다.
    return (
      <div className="route-summary guidance">
        <p className="route-note">실제 경로 조회 전</p>
        <p className="route-hint">지하철 기준 추정 약 {fmt(travel.estimate_minutes ?? travel.minutes)}분이에요. 실제 경로는 환승·버스·시각표에 따라 달라질 수 있어요.</p>
        {loadButton('실제 경로 불러오기')}
      </div>
    )
  }
  if (entry.status === 'loading') {
    return (
      <div className="route-summary">
        <p className="route-loading"><span className="spinner small" /> 경로를 불러오는 중…</p>
      </div>
    )
  }
  if (entry.status === 'error') {
    return (
      <div className="route-summary guidance">
        <StateMessage Icon={TriangleAlert} tone="error" title="경로를 불러오지 못했어요" role="alert">{entry.message}</StateMessage>
        {loadButton('실제 경로 다시 불러오기')}
      </div>
    )
  }
  if (entry.route.source === 'estimate') {
    // 실제 경로 조회에 실패해 추정 경로로 대체된 경우: 시각을 모르니 타임라인 대신 안내만 한다.
    return (
      <div className="route-summary guidance">
        <p className="route-note">실제 경로를 불러오지 못했어요 · 지하철 기준 추정 약 {entry.route.totalMinutes}분</p>
        {entry.note && <p className="route-hint">{entry.note}</p>}
        <EstimateFlow route={entry.route} color={color} />
        {loadButton('실제 경로 다시 불러오기')}
      </div>
    )
  }
  return (
    <div className="route-summary timeline-summary">
      <RouteTimeline
        route={entry.route}
        color={color}
        originName={origin.name}
        originAddress={origin.address}
        destinationName={destinationName}
        meetingTime={meetingTime}
        focusedSegment={segmentFocus?.participant === index ? segmentFocus.segment : null}
        onFocusSegment={(segment) => onFocusSegment(index, segment)}
        play={play ?? null}
        liveManual={liveMode}
      />
    </div>
  )
}

function TravelBars({
  destinationName,
  people, swapRoute,
  region,
  maxMinutes,
  routeSelection,
  routes,
  origins,
  meetingTime,
  plays,
  segmentFocus,
  onSelectRoute,
  onFocusSegment,
  onLoadRoute,
  liveMode,
}: {
  destinationName: string
  people: FormParticipant[]
  swapRoute: (index: number) => void
  region: Region
  maxMinutes: number
  routeSelection: RouteSelection
  routes: RouteEntries
  origins: { name: string; address: string }[]
  meetingTime: string
  plays: Record<string, TimelinePlay>
  segmentFocus: SegmentFocus | null
  onSelectRoute: (selection: RouteSelection) => void
  onFocusSegment: (participant: number, segment: number | null) => void
  onLoadRoute: (participant: number) => void
  liveMode: boolean
}) {
  return (
    <>
      <div className="travel-head">
        <h3>참여자별 이동시간</h3>
        <button
          type="button"
          className="btn ghost"
          aria-pressed={routeSelection === 'all'}
          onClick={() => onSelectRoute(routeSelection === 'all' ? null : 'all')}
        >
          {routeSelection === 'all' ? '경로 숨기기' : '모두 보기'}
        </button>
      </div>
      <ul className="bars" aria-label="참여자별 이동시간" key={region.station.id}>
        {region.participants.map((p, i) => {
          const person = people[i]
          const car = person?.transport === 'car'
          const detail = routes[routeKey(region.station.id, i)]
          const loaded = detail?.status === 'ok' ? detail : null
          const open = routeSelection === 'all' || routeSelection === i
          return (
            <li key={`${p.name}-${i}`} className={open ? 'open' : ''}>
              <button
                type="button"
                className={`bar-row${open ? ' selected' : ''}`}
                aria-expanded={open}
                aria-label={`${p.name} 이동 경로 ${open ? '숨기기' : '보기'}`}
                onClick={() => onSelectRoute(routeSelection === i ? null : i)}
              >
                <span className="bar-name">
                  <i className="dot" style={{ background: PARTICIPANT_COLORS[i] }} />
                  {p.name}
                </span>
                <span className="bar-track">
                  {car ? <span className="transport-tag">자동차</span> : (() => {
                    const e = routes[routeKey(region.station.id, i)]
                    const widthPct = (shownMinutes(p, e) / maxMinutes) * 100
                    return e?.status === 'ok' && e.route.source !== 'estimate' ? (
                      <SegmentBar route={e.route} widthPct={widthPct} />
                    ) : (
                      <span
                        className={`bar-fill${p.is_estimated ? ' estimated' : ''}`}
                        style={{ width: `${widthPct}%`, background: PARTICIPANT_COLORS[i] }}
                      >
                        {p.is_estimated && <em className="seg-est">추정</em>}
                      </span>
                    )
                  })()}
                </span>
                <span className="bar-value">
                  {car ? (loaded ? fmt(loaded.route.totalMinutes) + '분' : detail?.status === 'error' ? '조회 실패' : open ? '조회 중' : '미조회') : fmt(shownMinutes(p, detail)) + '분'}{!car && p.is_estimated && (!loaded || loaded.route.source === 'estimate') && <em className="badge">추정</em>}
                </span>
                {loaded && !car && <small className="transit-summary">{loaded.route.segments.filter(s => s.mode !== 'WALK').map(s => s.lineName).filter(Boolean).join(' → ') || '도보'} · 환승 {loaded.route.transfers}회</small>}
                <span className="route-cta" aria-hidden="true">{open ? '경로 닫기 ▴' : '경로 보기 ›'}</span>
              </button>
              <div className="route-detail" aria-hidden={!open}>
                <div className="route-detail-inner">
                  {open && loaded?.other && <button type="button" className="btn ghost" onClick={() => swapRoute(i)}>
                    {loaded.other.transfers < loaded.route.transfers ? '환승이 적은 경로' : '시간이 짧은 경로'} · {loaded.other.totalMinutes}분 · 환승 {loaded.other.transfers}회
                  </button>}
                  {open && (car ? <DriveDetail entry={detail} origin={person.origin?.name ?? p.name}
                    destination={destinationName} retry={() => onLoadRoute(i)} /> : <RouteDetail
                    entry={detail}
                    travel={p}
                    index={i}
                    color={PARTICIPANT_COLORS[i]}
                    origin={origins[i] ?? { name: p.name, address: '' }}
                    destinationName={region.station.name}
                    meetingTime={meetingTime}
                    play={plays[routeKey(region.station.id, i)]}
                    segmentFocus={segmentFocus}
                    onFocusSegment={onFocusSegment}
                    onLoadRoute={onLoadRoute}
                    liveMode={liveMode}
                  />)}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}

const KIND_ICONS = { meal: Utensils, cafe: Coffee, drink: Beer }

/** 선정 이유를 짧은 태그로: "역 3분", "평점 높음", "리뷰 많음" */
function reasonTags(place: Place): string[] {
  const tags = [`역 ${Math.max(1, Math.round(place.distance_m / 67))}분`]
  if (place.rating != null && place.rating >= 4.0 && (place.review_count ?? 0) >= 20) tags.push('평점 높음') // 리뷰가 적으면 높은 평점을 믿기 어렵다
  if ((place.review_count ?? 0) >= 100) tags.push('리뷰 많음')
  if (place.rating == null) tags.push('평점 정보 없음')
  return tags
}

function PlaceCard({ place, selected, onSelect }: { place: Place; selected: boolean; onSelect: () => void }) {
  const kind = placeKind(place)
  const KindIcon = KIND_ICONS[kind]
  return (
    <li className={`place-card${selected ? ' selected' : ''}`}>
      <button type="button" className="place-main" onClick={onSelect} aria-pressed={selected}>
        <span className={`place-icon ${kind}`}>
          <KindIcon size={22} strokeWidth={2.1} aria-hidden="true" />
          <b className="place-rank">{place.rank}</b>
        </span>
        <span className="place-body">
          <strong>{place.name}</strong>
          <span className="place-sub">
            {shortCategory(place.category)} · 역에서 {fmt(place.distance_m)}m
          </span>
          <span className="place-rating">
            {place.rating != null ? (
              <>
                <Star size={14} fill="currentColor" strokeWidth={0} aria-hidden="true" /> {place.rating.toFixed(1)}{' '}
                <small>(리뷰 {place.review_count?.toLocaleString()}개)</small>
              </>
            ) : (
              <small>평점 정보 없음</small>
            )}
          </span>
          <span className="place-opening">{!place.opening || place.opening === '확인 필요' ? '영업정보 확인 필요' : place.opening}</span>
          <span className="place-tags" title={place.reason}>
            {reasonTags(place).map((t) => (
              <span key={t} className="tag">{t}</span>
            ))}
          </span>
        </span>
        <span className="place-score" title="PlaceScore (0~1, 높을수록 이 모임에 어울리는 장소)">
          {place.score.toFixed(2)}
          <small>점수</small>
        </span>
      </button>
      <a className="place-link" href={kakaoPlaceUrl(place)} target="_blank" rel="noopener">
        카카오맵에서 보기 ↗
      </a>
      <PlaceScoreExplain place={place} />
    </li>
  )
}

export default function ResultPanel({
  people, swapRoute,
  data,
  selectedRegion,
  selectedPlaceId,
  routeSelection,
  routes,
  origins,
  plays,
  segmentFocus,
  onSelectRegion,
  onSelectPlace,
  onSelectRoute,
  onFocusSegment,
  onLoadRoute,
  onBack,
  share,
  liveMode,
  onToggleLive,
}: Props) {
  const winner = data.regions[0]
  const alternative = data.regions[3]
  const region = data.regions[selectedRegion]
  const maxMinutes = Math.max(...data.regions.flatMap((r) => r.participants.map((p) => p.minutes)), ...Object.values(routes).map((e) => (e.status === 'ok' ? e.route.totalMinutes : 0)))
  const purposeLabel = PURPOSE_OPTIONS.find((o) => o.value === data.meta.purpose)?.label ?? ''
  const hasEstimate = data.regions.some((r) => r.participants.some((p) => p.is_estimated))
  const { phase2, travel_source: travelSource } = data.meta
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  const estimateAvg = avg(region.participants.map((p) => p.estimate_minutes ?? p.minutes))
  const gain = estimateAvg - avg(region.participants.map((p) => p.minutes))
  // 1단계(그래프 추정, 버스 없음) 순위와 달라졌다면 실제 경로가 순위를 바꾼 것이다.
  const rankChange =
    travelSource !== 'estimate' && region.stage1_rank !== region.rank
      ? `추정 ${region.stage1_rank}위 → 실제 경로 반영 ${region.rank}위` +
        (gain >= 3 ? ` · 추정보다 평균 ${Math.round(gain)}분 빠름 (버스 등 지하철 외 경로 가능성)` : '')
      : null

  return (
    <div className="result">
      <header className="result-head">
        <button type="button" className="btn ghost" onClick={onBack}>
          ← 조건 다시 입력
        </button>
        <span className="chip">
          {purposeLabel} · {region.participants.length}명 · 지역 순위 · 전원 대중교통 기준
        </span>
      </header>

      {people.some(p => p.transport !== 'car') && <div className="live-bar">
        <button type="button" className={`btn ${liveMode ? 'live-on' : 'ghost'}`} aria-pressed={liveMode} onClick={onToggleLive}>
          {liveMode ? '● 실시간 도착정보 끄기' : '실시간 도착정보 활성화'}
        </button>
        <span className="live-hint">
          {liveMode
            ? '지금 기준 다음 열차·버스를 30초마다 갱신해요 (경로를 펼치면 승차역 옆에 표시)'
            : '지금 기준 도착정보를 확인할 수 있어요. 출발 30분 전부터는 자동으로 켜져요.'}
        </span>
      </div>}

      <PicksBanner picks={data.meta.picks} regions={data.regions} onSelect={onSelectRegion} />

      <section className="travel-overview" aria-label="이동시간 종합 1위">
        <h3>{winner.station.name} <small>이동시간 종합 {winner.rank}위</small></h3>
        <dl className="travel-metrics">
          {([['평균 이동시간', winner.metrics.avg_minutes], ['최대 이동시간', winner.metrics.max_minutes], ['이동시간 편차', winner.metrics.std_minutes]] as const).map(([label, minutes]) =>
            <div key={label}><dt>{label}</dt><dd>{Number(minutes.toFixed(1))}<small>분</small></dd></div>
          )}
        </dl>
      </section>
      <section className="discovery-card" aria-label="다른 지역 추천">
        <h3><span className="discovery-icon"><Compass size={19} aria-hidden="true" /></span>여긴 어때요?</h3>
        {alternative ? <>
          <h4>{neighborhoods[alternative.station.name] ?? alternative.station.name.replace(/역$/, '')} 일대</h4>
          <p>{data.meta.discovery_reason}</p>
          <div className="discovery-comparison">
            <strong>공평 추천({winner.station.name}) 대비</strong>
            <dl className="travel-metrics">
              {([['평균 시간', alternative.metrics.avg_minutes - winner.metrics.avg_minutes],
                ['최대 시간', alternative.metrics.max_minutes - winner.metrics.max_minutes],
                ['시간 격차', alternative.fairness.gap_minutes - winner.fairness.gap_minutes]] as const).map(([label, diff]) =>
                <div key={label}><dt>{label}</dt><dd>{Math.abs(diff) < 0.05 ? '동일' : <>
                  {diff > 0 ? '+' : '−'}{Number(Math.abs(diff).toFixed(1))}<small>분</small>
                </>}</dd></div>
              )}
            </dl>
          </div>
          <button className="discovery-action" type="button" aria-pressed={selectedRegion === 3} onClick={() => onSelectRegion(3)}>
            {alternative.station.name} 경로·가게 {selectedRegion === 3 ? '보는 중' : '보기'}<ArrowRight size={17} aria-hidden="true" />
          </button>
        </> : <p>이동 부담이 비슷한 다른 후보가 없어요.</p>}
      </section>
      <details className="candidate-comparison">
        <summary>최종 비교 후보 {data.meta.comparison.length}곳 · 이동시간 비교</summary>
        <table><caption>전원 대중교통 기준 · 단위 분</caption><thead><tr>{['MeetPick', '지역', '평균', '최장', '최장−최단'].map(label => <th key={label}>{label}</th>)}</tr></thead>
          <tbody>{data.meta.comparison.map(row => <tr key={row.id}><td>{row.rank}위</td>
            <th scope="row">{row.name}{row.lowest_average && <small>평균 1위</small>}{row.estimated && <small>추정 포함</small>}</th>
            <td>{row.avg.toFixed(1)}</td><td>{row.maximum.toFixed(1)}</td><td>{row.gap.toFixed(1)}</td></tr>)}</tbody>
        </table>
      </details>
      <div className="tabs" role="tablist" aria-label="추천 지역" data-count={data.regions.length}>
        {data.regions.slice(0, 3).map((r, i) => (
          <button
            key={r.station.id}
            type="button"
            role="tab"
            aria-selected={i === selectedRegion}
            className={i === selectedRegion ? 'active' : ''}
            onClick={() => onSelectRegion(i)}
          >
            <span className="tab-rank">{r.rank === 1 && <Crown size={14} strokeWidth={2.4} aria-hidden="true" />}{r.rank}위</span>
            <span className="tab-name">{r.station.name}</span>
            {data.meta.picks.differs && r.rank === data.meta.picks.satisfaction_rank && <span className="tab-chip">장소 좋은 곳</span>}
            {data.meta.picks.differs && r.rank === data.meta.picks.fair_rank && <span className="tab-chip fair">가장 공평</span>}
          </button>
        ))}
      </div>

      <section className={`region${region.rank === 1 ? ' hero' : ''}`} role="tabpanel" aria-label={`${region.rank}위 ${region.station.name}`}>
        <div className="region-title">
          <h2>
            {region.station.name}
            {region.rank === 1 && <span className="pick-badge"><Crown size={14} strokeWidth={2.4} aria-hidden="true" /> PICK</span>}
          </h2>
          <FairnessBadge region={region} />
        </div>
        {region.station.lines.length > 0 && <p className="lines">{region.station.lines.join(' · ')}</p>}
        <p className={`source-line${travelSource === 'estimate' ? ' estimate' : ''}`}>
          {travelSource === 'estimate'
            ? '지역 순위 산정 기준 · 지하철 추정 시간'
            : `지역 순위 산정 기준 · ${travelSource === 'google' ? 'Google' : 'ODsay'} 실제 경로 기준 (후보 ${phase2.candidates}곳 중 최종 ${data.regions.length}곳)`}
        </p>
        {rankChange && <p className="rank-change">{rankChange}</p>}
        <p className="reason bubble">{region.reason}</p>
        <RegionScoreExplain region={region} weights={data.meta.weights} />

        <TravelBars destinationName={region.places.find(p => p.id === selectedPlaceId)?.name ?? region.station.name} people={people} swapRoute={swapRoute}
          region={region}
          maxMinutes={maxMinutes}
          routeSelection={routeSelection}
          routes={routes}
          origins={origins}
          meetingTime={data.meta.meeting_time}
          plays={plays}
          segmentFocus={segmentFocus}
          onSelectRoute={onSelectRoute}
          onFocusSegment={onFocusSegment}
          onLoadRoute={onLoadRoute}
          liveMode={liveMode}
        />

        <dl className="metrics">
          <div>
            <dt><Clock size={16} aria-hidden="true" /> 평균</dt>
            <dd>{region.metrics.avg_minutes.toFixed(1)}분</dd>
          </div>
          <div>
            <dt><TrendingUp size={16} aria-hidden="true" /> 최대</dt>
            <dd>{region.metrics.max_minutes.toFixed(1)}분</dd>
          </div>
          <div>
            <dt><Scale size={16} aria-hidden="true" /> 편차</dt>
            <dd>{region.metrics.std_minutes.toFixed(1)}분</dd>
          </div>
        </dl>
      </section>

      <section className="places">
        <h3>이 지역 추천 장소 {region.places.length > 0 && `Top ${region.places.length}`}</h3>
        <p>{fmtDay(data.meta.meeting_time)} {fmtClock(data.meta.meeting_time)} 기준 · 영업 예상인 곳부터 표시해요.</p>
        {region.places.length === 0 ? (
          <StateMessage Icon={MapPinOff} title="이 근처엔 조건에 맞는 장소가 없어요">
            다른 지역 탭을 눌러보거나, 모임 목적을 바꿔서 다시 추천받아 보세요.
          </StateMessage>
        ) : (
          <ul>
            {[...region.places].sort((a,b) => Number(b.opening === '영업 예상') - Number(a.opening === '영업 예상')).map((p) => (
              <PlaceCard
                key={p.id}
                place={p}
                selected={p.id === selectedPlaceId}
                onSelect={() => onSelectPlace(p.id === selectedPlaceId ? null : p.id)}
              />
            ))}
          </ul>
        )}
      </section>

      <footer className="notes">
        {data.meta.age_preference.is_assumed && (
          <p>※ 연령대별 장소 선호도는 실제 데이터가 아닌 임의로 정한 설정값이에요.</p>
        )}
        {hasEstimate && (
          <p>
            ※ '추정'은 실제 경로 확인에 실패해 지하철 그래프로 계산한 이동시간이에요
            {phase2.reason ? ` (${phase2.reason})` : ''}.
          </p>
        )}
        {data.meta.place_warnings.map((w) => (
          <p key={w}>※ {w}</p>
        ))}
      </footer>

      <ShareBar text={share.text} url={share.url} loggedIn={share.loggedIn} />
    </div>
  )
}
