@docs/개발규칙.md

# CLAUDE.md — 보상드림 개발팀

공통 규칙(역할·작업 카드·Git·비밀값·코드 구조·수집 예절·회원·결제·테스트·배포·보고 형식)은 위 `docs/개발규칙.md`가 기준이다. 작업은 GitHub 이슈 카드로 받는다(개발규칙 2장). 여기에는 그 밖의 것만 적는다.
규칙과 작업지시서가 부딪치면 멈추고 LK에게 묻는다.

## 이 저장소만의 약속
- 작업 순서와 형식은 `docs/작업지시서.md`(할 일 / 확인 / 보고)를 따른다.
- 사업지구 안·같은 시군구 물건은 제외하지 않고 '보상 연계' 가점을 준다(필지 일치 +40, 같은 시군구 +20, 값은 `collect.config.json` market.score). 고시·공고된 공개 정보만 쓴다(LK 결정 2026-12-13).
- DB 주소·DB 비밀번호도 키와 똑같이 비밀값으로 다룬다.
- 보고는 한국어로, 짧고 쉬운 문장으로 쓴다(형식은 개발규칙 12장, 카드 댓글로).

## 역할(.claude/agents/)
| 역할 | 담당 |
|---|---|
| api-collector | scripts/collect/ (받기·변환까지, 점수는 안 함) |
| railway-infra | scripts/lib/db.mjs, railway.json, package.json (DB 파일 data/는 커밋 안 함) |
| site-ui | site/ (점수·집계 같은 계산은 site/lib 순수 함수) |
| qa-reviewer | 읽기 전용(tests/만 수정) |
| content-editor | content/ |

각 역할은 담당 폴더 밖을 수정하지 않는다. docs/는 코드를 바꾼 역할이 같은 커밋에서 고친다(개발규칙 5장).
