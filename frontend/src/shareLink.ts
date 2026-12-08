// 추천 입력값 ↔ URL 쿼리(?s=...) 변환, 공유 메시지 문구 만들기.
import { routeKey, type RouteEntries } from './routes'
import { AGE_OPTIONS, MAX_PARTICIPANTS, MIN_PARTICIPANTS } from './constants'
import type { AgeGroup, Purpose, RecommendResponse } from './types'
import type { FormParticipant } from './validate'

export const SHARE_PARAM = 's'

interface Shared {
  v: 1
  regionId?: string
  placeId?: string
  /** [이름, 위도, 경도, 연령대, 출발지 이름, 출발지 주소] */
  p: [string, number, number, AgeGroup, string, string, ("car" | "transit")?][]
  u: Purpose
  /** 약속 시간 'YYYY-MM-DDTHH:mm' (서울 시각) */
  t: string
}

export interface SharedInput {
  regionId?: string
  placeId?: string
  participants: FormParticipant[]
  purpose: Purpose
  meetingTime: string
}

const b64 = {
  enc: (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))),
}

/** 결과를 다시 볼 수 있는 주소. 입력값만 담고, 결과는 접속할 때 다시 계산한다. */
export function buildShareUrl(input: SharedInput, origin = window.location.origin): string {
  const payload: Shared = {
    v: 1,
    p: input.participants.map((p) => [p.name, p.origin!.lat, p.origin!.lng, p.age, p.origin!.name, p.origin!.address, p.transport ?? 'transit']),
    regionId: input.regionId, placeId: input.placeId,
    u: input.purpose,
    t: input.meetingTime,
  }
  return `${origin}/?${SHARE_PARAM}=${b64.enc(JSON.stringify(payload))}`
}

/** 주소의 ?s= 를 해석한다. 형식이 틀리거나 값이 이상하면 null (조용히 첫 화면으로 간다). */
export function parseShareParam(value: string | null): SharedInput | null {
  if (!value) return null
  try {
    const d = JSON.parse(b64.dec(value)) as Shared
    const ages = AGE_OPTIONS.map((o) => o.value)
    if (d.v !== 1 || !Array.isArray(d.p) || d.p.length < MIN_PARTICIPANTS || d.p.length > MAX_PARTICIPANTS) return null
    if (!['meal', 'cafe', 'drink'].includes(d.u) || typeof d.t !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(d.t)) return null
    const participants: FormParticipant[] = []
    for (const [i, row] of d.p.entries()) {
      const [name, lat, lng, age, placeName, address] = row
      if (typeof name !== 'string' || !Number.isFinite(lat) || !Number.isFinite(lng) || !ages.includes(age)) return null
      participants.push({
        transport: row[6] === 'car' ? 'car' : 'transit', key: i + 1, name: name.slice(0, 20), age,
        origin: { id: `shared-${i}`, name: String(placeName ?? ''), address: String(address ?? ''), category: '', lat, lng },
      })
    }
    return { participants, purpose: d.u, meetingTime: d.t,
      regionId: typeof d.regionId === 'string' ? d.regionId.slice(0, 80) : undefined,
      placeId: typeof d.placeId === 'string' ? d.placeId : undefined }
  } catch {
    return null
  }
}

/** 카카오톡 메시지 본문 (카카오 text 템플릿 한도 200자). 1위 지역, 추천 장소 3곳, 참여자별 이동시간. */
export function buildShareText(data: RecommendResponse, index = 0, placeId: string | null = null, people: FormParticipant[] = [], routes: RouteEntries = {}): string {
  const top = data.regions[index]
  const places = top.places.find(p => p.id === placeId)?.name
  const times = top.participants.map((p, i) => {
    const entry = routes[routeKey(top.station.id, i)]
    if (people[i]?.transport === 'car') {
      const time = entry?.status === 'ok' ? entry.route.totalMinutes + '분' : entry?.status === 'error' ? '조회 실패' : '미조회'
      return p.name + ' 자동차 ' + time
    }
    const route = entry?.status === 'ok' ? entry.route : undefined
    const estimated = route ? route.source === 'estimate' : p.is_estimated
    return p.name + ' 대중교통 ' + (estimated ? '약 ' : '') + Math.round(route?.totalMinutes ?? p.minutes) + '분'
  }).join(' · ')
  let text = `📍 모임 지역: ${top.station.name}\n🍽 약속 장소: ${places || '미선택'}\n${times}`
  if (text.length > 200) text = `${text.slice(0, 199)}…`
  return text
}
