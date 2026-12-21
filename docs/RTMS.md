# 국토교통부 실거래가 API 명세 요약

원본: 국토교통부 실거래가 정보 오픈API 활용 가이드 6종(상업업무용·오피스텔은 12-14 추가) (한국부동산원 운영, HWP). LK가 2026-12-14에 받아 둔 문서를 옮겨 적은 것이다.
값은 문서 그대로다. **토지 매매는 2026-12-14 실제 응답으로 확인**했다(서울 4개 구 4,879건, 칸 이름 문서와 같음). 아파트·단독·상업업무용·오피스텔은 **2026-12-16 실제 응답으로 확인**했다(강남구 2026-10, 칸 이름 문서와 같음). 아파트 상세는 쓰지 않아 미확인.

코드: `scripts/collect/sources/rtms.mjs`(받기·변환), `scripts/lib/db.mjs`(SQLite `rtms_trade`·`rtms_fetch_log`), `site/lib/tradeStats.mjs`(집계), `npm run collect:rtms`. 아파트 상세(4번)는 아직 받지 않는다.

## 공통

| 항목 | 내용 |
|---|---|
| 방식 | REST GET, 응답 **XML만** (JSON 표기 없음) |
| 인증 | `serviceKey` (공공데이터포털 인증키, URL 인코딩). API마다 활용신청 따로 |
| 필수 요청 | `LAWD_CD` 지역코드 5자리(법정동코드 앞 5자리 = 시군구, 예 11110 종로구), `DEAL_YMD` 계약년월 6자리(예 202407) |
| 선택 요청 | `pageNo`(기본 1), `numOfRows`(기본 10) |
| 응답 머리 | `response.header.resultCode`(정상 `000`), `resultMsg`(`OK`) |
| 응답 몸통 | `response.body.items.item[]`, `numOfRows`, `pageNo`, `totalCount` |
| 갱신 | 일 1회 |
| 성능 | 평균 500ms, 최대 30 tps |
| 서비스 시작 | 2024-07-17 (구 API에서 필드 이름이 소문자 → camelCase로 바뀜) |

에러 코드: 01·02·04·05 제공기관 장애, 03 데이터 없음, 10 serviceKey 없음, 11 필수 파라미터 없음, 12 서비스 없음·폐기, 20 활용 미승인(신청 후 2~3일), 22 일일 한도 초과, 30 미등록 키 또는 **URL 인코딩 누락**, 31 기간 만료, 32 미등록 도메인·IP.

실측(12-14): 활용신청 직후 미승인 상태에서는 문서의 20이 아니라 **30**(`SERVICE_KEY_IS_NOT_REGISTERED_ERROR`)이 왔다. 승인이 반영되는 동안에는 같은 키로 성공·30·22가 섞여 나왔다(토지: 137번 성공 뒤 22, 이어서 다시 30). 수집기는 20·22·30·31·32가 나오면 바로 멈추고, 받은 달은 기록돼 있어 다음 실행에서 이어 받는다.

## 1. 토지 매매 — 우선

- 주소: `https://apis.data.go.kr/1613000/RTMSDataSvcLandTrade/getRTMSDataSvcLandTrade`

| 필드 | 뜻 | 예 |
|---|---|---|
| sggCd / sggNm | 시군구 코드·이름 | 11110 / 종로구 |
| umdNm | 법정동 | 부암동 |
| jibun | 지번 (**일부 가림**) | `2**` |
| jimok | 지목 | 도로 |
| landUse | 용도지역 | 제1종일반주거지역 |
| dealYear / dealMonth / dealDay | 계약일 | 2024 / 7 / 26 |
| dealArea | 거래면적(㎡) | 116 |
| dealAmount | 거래금액(**만원, 쉼표 포함 문자열**) | `8,000` |
| shareDealingType | 지분거래구분 | 지분 |
| cdealType / cdealDay | 해제 여부 / 해제사유 발생일 | |
| dealingGbn | 중개거래·직거래 | 중개거래 |
| estateAgentSggNm | 중개사 소재지 | 경기 하남시 |

## 2. 단독·다가구 매매

- 주소: `.../1613000/RTMSDataSvcSHTrade/getRTMSDataSvcSHTrade`
- 필드: sggCd, umdNm, houseType(단독/다가구), jibun, totalFloorAr(연면적), plottageAr(대지면적), dealYear/Month/Day, dealAmount(만원), buildYear, cdealType, cdealDay, dealingGbn, estateAgentSggNm, slerGbn, buyerGbn(개인/법인/공공기관/기타)

## 3. 아파트 매매

- 주소: `.../1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade`
- 필드: sggCd, umdNm, aptNm, jibun, excluUseAr(전용면적), dealYear/Month/Day, dealAmount, floor, buildYear, cdealType, cdealDay, dealingGbn, estateAgentSggNm, rgstDate(등기일자), aptDong, slerGbn, buyerGbn, landLeaseholdGbn(토지임대부)

## 4. 아파트 매매 상세

- 주소: `.../1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev`
- 3번 필드 + umdCd(법정동 읍면동코드), landCd, bonbun, bubun(본번·부번), roadNm, roadNmSggCd, roadNmCd, roadNmSeq, roadNmbCd, roadNmBonbun, roadNmBubun, aptSeq(단지 일련번호)

## 5. 상업업무용 부동산 매매

- 주소: `.../1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade` (수집 종류 이름 `nrg`)
- 필드: sggCd, sggNm, umdNm, buildingType(일반/집합), jibun, buildingUse(건물 주용도), landUse(용도지역), dealYear/Month/Day, floor, buildYear, dealAmount(만원), shareDealingType, plottageAr(대지면적), buildingAr(건물면적), cdealType, cdealDay, dealingGbn, estateAgentSggNm, slerGbn, buyerGbn
- 명세 표에는 해제여부가 소문자 `cdealtype`, 예제 응답에는 `cdealType`으로 적혀 있다 → 둘 다 읽는다.
- 집합건물은 대지면적이 비어 온다 → ㎡당 가격은 건물면적(buildingAr)으로 계산한다.
- 2026-12-16 실제 응답 확인.

## 6. 오피스텔 매매

- 주소: `.../1613000/RTMSDataSvcOffiTrade/getRTMSDataSvcOffiTrade` (수집 종류 이름 `offi`)
- 필드: sggCd, sggNm, umdNm, jibun, offiNm(단지명), excluUseAr(전용면적), dealYear/Month/Day, dealAmount(만원), floor, buildYear, cdealType, cdealDay, dealingGbn, estateAgentSggNm, slerGbn, buyerGbn
- ㎡당 가격은 전용면적으로 계산한다. 지분거래 칸은 없다.
- 2026-12-16 실제 응답 확인.

## 쓸 때 주의

- 하루 호출 한도: API마다 따로 센다. **토지는 하루 1,000번**(2026-12-16 실측: 1,000번 성공, 1,001번째에 오류 22). 아파트·단독·상업·오피스텔은 하루 약 3,000번까지 막히지 않았고 실제 한도는 모른다(설정 10,000은 시험값). `collect.config.json` market.rtms.dailyLimit·dailyLimits·limitScope. `npm run collect:rtms -- --plan`으로 종류별 예상 호출 수(시군구 × 받을 달)와 오늘 몫을 먼저 본다. 넘치면 토지부터 받고 나머지는 다음 날. 쓴 호출 수는 DB `api_calls`에 날짜별로 쌓는다.
- 토지 이어 받기(카드 #19): 맥북 launchd `kr.bosang.rtms-land`가 매일 09:00에 `collect.mjs rtms --kind land`를 돌린다. 83개 지역코드를 다 받으면 스스로 지워진다. 기록 `~/Library/Logs/bosang/rtms-land.log`. 처음 한 번 macOS의 데스크탑 폴더 접근 허용이 필요하다. 미리 지우려면 `launchctl bootout gui/$(id -u)/kr.bosang.rtms-land` 뒤 `~/Library/LaunchAgents/kr.bosang.rtms-land.plist` 삭제.
- 시군구 × 한 달 단위로만 받는다. 3년치는 시군구당 36번 호출 → 받은 달은 `rtms_fetch_log`에 저장해 두고 새 달 + 최근 2개월만 받는다.
- 지역코드는 법정동코드 앞 5자리다(통계청 SGIS 코드와 다르다, 예 종로구 11110 vs 11010). 수도권 코드표는 `rtms.mjs`의 `CAPITAL_LAWD`. 부천·화성·인천의 새 구는 지난 달 거래까지 새 코드로만 나온다(12-16 확인). 인천 새 코드: 제물포구 28125, 영종구 28155, 서해구 28275, 검단구 28290. 옛 코드는 0건이라 뺐고, 받았는데 0건인 코드는 수집기가 알려 준다.
- 집계에는 36개월을 다 받은 시군구만 넣는다(구가 여럿인 시는 모든 구). 덜 받은 곳이 섞이면 '기준 달 = 100' 지수가 틀어진다.
- 같은 달을 다시 받으면 그 달을 통째로 바꿔 넣는다. 해제·등기일 칸이 나중에 채워져 같은 거래가 두 번 세어지는 것을 막는다.
- 토지 지번이 가려져 있어 **특정 필지의 거래는 알 수 없다.** 같은 법정동·지목·용도지역의 최근 거래까지만 비교할 수 있다.
- `dealAmount`는 쉼표를 빼고 숫자로 바꾼다. 단위는 만원.
- 지분거래(`shareDealingType`)와 해제된 거래(`cdealType` 값 있음)는 시세 계산에서 뺀다.
- 빈 값이 공백 한 칸(`" "`)으로 오므로 trim 한다.
- 결과가 1건이면 `item`이 배열이 아니라 객체로 올 수 있다(XML→JSON 변환 시). 항상 배열로 바꾼다.

## 시세 지표 (카드 #19, LK 2026-12-17)

- **아파트 시세 지수** `aptprice.json`: 아파트를 집계할 때 DB 거래로 같이 만든다(추가 호출 없음). 같은 단지·같은 면적끼리 비교한 지수(첫 달 = 100, `site/lib/priceIndex.mjs` `matchedIndex`). 단순 중위가격은 그달에 팔린 단지 구성에 따라 크게 흔들려서 쓰지 않는다. 해제·직거래는 뺀다. 공식 지수가 아니라 자체 계산이다.
- **표준지공시지가**: `content/market/pyojunji.json`에 시·도별 변동률과 출처를 적으면 빌드가 지수로 바꾼다. 매년 1월 말 공시 뒤 한 줄을 더한다. 확인 안 된 값은 null(선을 잇지 않음). 2026년 인천 1.33은 국토부 발표를 옮긴 기사 기준(원표 미대조).

## 주 단위·권역·공식 지수 (카드 #20, LK 2026-12-21)

- **이번 달도 받기**: `market.rtms.currentMonthKinds`(지금 `apt`)는 36개월 + 최근 2달에 더해 이번 달도 매번 받는다(시군구당 1번, 오늘 이미 받은 곳은 건너뜀). 월 집계·거래량에는 넣지 않고 주 단위 지수에만 쓴다.
- **매일 다시 받기**: 맥북 launchd `kr.bosang.rtms-apt`가 매일 09:30에 `collect.mjs rtms --kind apt`를 돌린다(약 250번 호출). 기록 `~/Library/Logs/bosang/rtms-apt.log`. 끄기: `launchctl bootout gui/$(id -u)/kr.bosang.rtms-apt` 뒤 `~/Library/LaunchAgents/kr.bosang.rtms-apt.plist` 삭제.
- **권역 선**: `market.rtms.priceGroups`. 서울 권역 = 강남4구(강남·서초·송파·강동), 한강벨트(마포·용산·성동·광진·동작·영등포·양천), 그 밖의 서울(`{ "rest": "서울" }` = 나머지 구). `aptprice.json`의 `groups`에 월 선, `weekly.groups`에 주 선. 화면 지역 버튼 "서울 권역".
- **주 단위 지수**: 계약일(`deal_date`)이 속한 주(월요일 시작)끼리 같은 단지·같은 면적 비교(`matchedIndex` 그대로), 그 위에 4주 이동평균(`priceIndex.mjs` `weeklyIndex`). 창 안에 값이 절반 이상일 때만 점을 낸다. 한 주 거래 30건 미만은 점선·툴팁 "표본 적음", 최근 4주는 잠정(점선). 설정 `market.rtms.weekly`(weeks 104, ma 4, minN 30, provisionalWeeks 4). 화면 "월 / 주" 단위 버튼(기본 월). 주 단위는 거래량 막대 없이 선만.
- **공식 비교선(R-ONE)**: `npm run collect:rone` → `tools/market/data/roneweekly.json`. 키 `REB_RONE_KEY`(.env.local). 통계표 `T244183132827305`(주간 매매가격지수, 아파트), 지역 CLS_ID는 `market.rone`에. 지역마다 한 번 부르면 2012년부터 약 760행이 온다. 키가 안 먹으면 sample 모드(5건)로 오므로 수집기가 멈춘다. API가 CORS를 지원하지 않아 수집기에서만 부른다. 화면에서는 주 단위 그래프의 회색 선이고, 서울 권역에서는 강남4구와 같은 범위인 '서울 동남권'을 보여 준다.
- **지가지수(R-ONE, 월)**: 같은 `collect:rone`이 지역별 지가지수(`A_2024_00901`, 수도권·서울·경기·인천)를 받아 `tools/market/data/index.json`(시장 지표 '지가지수' 선)을 쓴다. 지가변동률(`A_2024_00903`)을 쌓은 것과 같은 정보다. 첫 달은 실거래 지표와 같게(이번 달에서 36개월 전) 맞춘다. 마지막 달은 발표 시점 때문에 실거래보다 1달쯤 늦다. 그래프의 기본 기준 달은 모든 선에 값이 있는 첫 달이다.
