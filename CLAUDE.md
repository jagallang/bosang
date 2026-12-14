# CLAUDE.md — 보상드림 개발팀

## 작업 규칙
- 작업 브랜치는 `refactor/clean-architecture-v8` 이다.
- 키·비밀번호·DB 주소는 코드, 커밋, 출력, 채팅에 절대 남기지 않는다. `.env.local`과 Railway 환경변수만 쓴다.
- 코드를 고치면 `npm test`를 통과시킨다. 새 수집 코드에는 가짜 응답 테스트를 함께 만든다.
- 작업지시서는 `docs/작업지시서.md` 형식(할 일 / 확인 / 보고)을 따른다.
- 보상 사업지구 안의 물건은 점수에서 제외한다(공직자 원칙).
- 한국어로 보고하고, 문장은 짧고 쉽게 쓴다.

## 역할(.claude/agents/)
| 역할 | 담당 |
|---|---|
| api-collector | scripts/collect/, scripts/gongmae/ |
| railway-infra | db/, railway.json, package.json |
| site-ui | site/ |
| qa-reviewer | 읽기 전용(tests/만 수정) |
| content-editor | content/ |

각 역할은 담당 폴더 밖을 수정하지 않는다.
