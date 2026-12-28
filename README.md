# Morning Brief · 아침 브리핑

관심 키워드로 뉴스를 찾고, 공개 X 게시물과 공식 발표를 대조하고, 저장한 이슈의 변화를 추적하는 개인용 브리핑입니다. Cloudflare Workers가 수집과 검색을 담당하고 Upstage Solar가 공식 자료를 골라 한국어로 요약합니다.

[이슈 보드](https://brief.aajoayo.com/) · [뉴스·X 검색](https://brief.aajoayo.com/now) · [AI 요약본](https://brief.aajoayo.com/#summary) · [사용 가이드](docs/usage.md)

## 1분 시연

1. **뉴스·X 검색**에서 `증시, 삼성전자`를 입력하고 **즉시 조회**를 누릅니다. 같은 키워드의 일반 뉴스와 네이버 뉴스를 나란히 볼 수 있습니다.
2. **X·공식 대조**에서 게시물과 관련 기관 발표를 비교합니다. 원문을 열어 게시물의 주장과 발표 내용이 일치하는지 확인합니다.
3. **Solar 핵심 뉴스**에서 선정 이유와 요약 근거를 읽습니다. 관심 있는 일반 기사나 요약을 보관함에 저장하고 **후속 추적**을 켭니다.

## 데이터가 흐르는 방식

```mermaid
flowchart LR
    A["키워드 입력"] --> B["즉시 조회"]
    B --> C["일반 뉴스"]
    B -->|함께 조회| D["네이버 뉴스 API"]
    C --> E["국내 RSS · 공식 자료 · Google/Bing"]
    E --> F["최근 24시간 · 중복 제거"]
    D --> G["정확도순 · 주제당 최대 10건"]
    A --> H["Solar 핵심 뉴스"]
    H --> I["공식 발표와 연구 자료"]
    I --> J["중요도 선별 · 한국어 요약"]
```

| 기능 | 처리 방식 |
| --- | --- |
| 뉴스 검색 | 미리 수집한 자료가 충분하면 바로 표시합니다. 외부 검색이 필요할 때는 서비스별 상태를 확인하고, Google 뉴스가 지연되면 Bing을 먼저 시도합니다. |
| 네이버 뉴스 | 사용자가 조회를 요청한 키워드만 전송합니다. 제공 순서와 원문 링크를 유지하며, 별도 목록에 표시합니다. 보관함, 후속 추적, Solar 입력에서 제외합니다. |
| X 게시물 | 공개 색인과 공유 링크에서 확인 가능한 일부 게시물을 찾습니다. 원문과 대조한 게시물에서 확인된 반응 수치로 정렬합니다. |
| Solar | 공식 자료에서 영향 범위, 새로 확인된 사실, 구체적인 근거를 기준으로 선별합니다. 일반 뉴스 검색, 네이버 조회와 X 정렬에는 Solar를 호출하지 않습니다. |
| 보관함 | 키워드와 저장한 항목은 해당 브라우저에서 관리합니다. 다른 기기로 자동 동기화되지 않습니다. |

기본 관심사와 공개 자료는 예약 작업으로 갱신합니다. 한국 시간 오전 8시를 기준으로 이전 24시간의 기사를 모으고, 오전 8시 30분에 아침판을 공개합니다. 검색처에 문제가 생겼을 때는 결과가 없는 경우와 구분해 수집 상태를 표시합니다.

## 테스트

Node.js 24 및 Python 3 환경에서 아래 명령을 저장소 루트에서 실행합니다. 기본 테스트는 운영 계정, API 키, 실제 뉴스 데이터 없이 실행할 수 있습니다.

```sh
node --no-warnings --test test/run-tests.mjs tests/*.mjs
python3 -B tests/test_naver_setup.py
```

Cloudflare 빌드와 로컬 Worker 테스트에는 pnpm, Wrangler, Miniflare가 추가로 필요합니다. 검증에 사용한 버전은 Wrangler 4.177.0과 Miniflare 5.20261217.1입니다. 아래 예시는 개발 도구를 임시 경로에 설치하고 모의 응답으로 동작을 확인합니다.

```sh
pnpm install --frozen-lockfile
tool_dir="$(mktemp -d)"
npm install --prefix "$tool_dir" wrangler@4.177.0 miniflare@5.20261217.1
"$tool_dir/node_modules/.bin/wrangler" deploy --dry-run --config wrangler.example.jsonc --outdir test/.bundle
export MF="$tool_dir/node_modules/miniflare"
node test/worker/bundle-check.cjs
node test/worker/relay-check.cjs
```

## 별도 환경에서 운영할 때

- [wrangler.example.jsonc](wrangler.example.jsonc)를 `wrangler.jsonc`로 복사하고 Worker 이름, 도메인, `APP_ORIGIN`, D1 이름과 ID를 운영할 환경에 맞춥니다. 새 D1에는 [schema.sql](schema.sql)을 적용합니다.
- Worker에서 D1 데이터베이스 `DB`, Durable Object `SEARCH_RELAY`, 브라우저 바인딩 `PUBLIC_BROWSER`를 사용합니다. 예약 작업은 예시 설정의 `triggers`에 있습니다.
- 관리자 비밀번호 `BRIEF_PASSWORD`, 요약용 `SOLAR_API_KEY`, 네이버 검색용 `NAVER_CLIENT_ID`와 `NAVER_CLIENT_SECRET`은 Cloudflare의 비밀 설정으로 관리합니다. API 키나 운영 데이터는 이 저장소에 포함하지 않습니다.
- `네이버 뉴스 연결.command`는 기존 운영 도메인을 확인하는 macOS용 관리 도구입니다. 다른 프로젝트에서는 해당 Worker에 비밀 설정을 직접 등록합니다.
- Solar를 새로 호출하면 연결한 계정의 크레딧을 사용합니다. 자동 발행과 방문자 요청을 허용할 때는 사용량을 확인하세요.

## 코드 안내

| 파일 | 역할 |
| --- | --- |
| [src/cloud.js](src/cloud.js) · [src/worker.js](src/worker.js) | Worker 진입점과 예약 수집 |
| [src/now-page.js](src/now-page.js) · [src/naver-panel.js](src/naver-panel.js) | 키워드 편집과 두 검색 결과의 독립 표시 |
| [src/personal.js](src/personal.js) · [src/search-relay.js](src/search-relay.js) | 일반 뉴스 수집, 중복 요청 조정과 재시도 대기 |
| [src/naver-news.js](src/naver-news.js) | 네이버 뉴스 API 호출과 원문 주소 검증 |
| [src/x-posts.js](src/x-posts.js) · [src/x-signals.js](src/x-signals.js) | 공개 X 게시물 검색과 반응 확인 |
| [src/solar-editor.js](src/solar-editor.js) · [src/solar-reader.js](src/solar-reader.js) | 공식 자료 선별과 요약 검증 |
| [src/shelf.js](src/shelf.js) | 브라우저 보관함 |
