# 국토교통부 실거래가 API 명세 요약

원본: 국토교통부 실거래가 정보 오픈API 활용 가이드 4종 (한국부동산원 운영, HWP). LK가 2026-12-14에 받아 둔 문서를 옮겨 적은 것이다.
값은 문서 그대로이며, 실제 응답으로는 아직 확인하지 않았다.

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

## 쓸 때 주의

- 시군구 × 한 달 단위로만 받는다. 3년치는 시군구당 36번 호출 → 받은 달은 저장해 두고 새 달만 받는다.
- 토지 지번이 가려져 있어 **특정 필지의 거래는 알 수 없다.** 같은 법정동·지목·용도지역의 최근 거래까지만 비교할 수 있다.
- `dealAmount`는 쉼표를 빼고 숫자로 바꾼다. 단위는 만원.
- 지분거래(`shareDealingType`)와 해제된 거래(`cdealType` 값 있음)는 시세 계산에서 뺀다.
- 빈 값이 공백 한 칸(`" "`)으로 오므로 trim 한다.
- 결과가 1건이면 `item`이 배열이 아니라 객체로 올 수 있다(XML→JSON 변환 시). 항상 배열로 바꾼다.
