// 글 초안 카드 배경 그림(OpenAI Images) 시험의 환경(시험 파일이 아니라 npm test가 직접 돌리지 않음). 실제 OpenAI는 부르지 않는다.
// 2026-12-09 글 초안 본문·계약서 AI가 Claude로 옮겨 가짜 Claude는 tests/claude-fixtures.mjs에 있다. 이 파일에는 그림 쪽만 남긴다.
// - blogEnv: 글 초안이 켜진 env(Claude 설정, claude-fixtures.mjs) + 그림용 OpenAI 키. 그림 모델·단가는 코드 상수를 쓴다.
import { blogEnv as claudeBlogEnv, installNetworkTrap } from "./claude-fixtures.mjs";

export const FAKE_OPENAI_KEY = "ZZOPENAI-7F3A-0000000000000000";

export const blogEnv = (db, extra = {}) => claudeBlogEnv(db, { OPENAI_API_KEY: FAKE_OPENAI_KEY, ...extra });

export { installNetworkTrap };
