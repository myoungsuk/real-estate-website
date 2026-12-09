// AI 요청 오류(고정 코드만 담는다). Claude 부품(claude-client.mjs)과 카드 배경 그림의 OpenAI 부품(openai-client.mjs)이 같이 쓴다.
// 키·요청 본문·응답 본문·오류 글(message)은 담지 않는다. 고정 코드·HTTP 상태·요청 ID와, OpenAI 400일 때 오류 이름표(type·code·param)만 담는다.
export class WorkAiError extends Error {
  constructor(code, { status = null, upstreamRequestId = null, upstreamError = null, beforeStream = false } = {}) {
    super(code);
    this.name = "WorkAiError";
    this.code = code;
    this.status = status;
    this.upstreamRequestId = upstreamRequestId;
    // OpenAI 400일 때 오류의 type·code·param 이름표만(error.message는 읽지 않음). Claude 쪽은 늘 null이다.
    this.upstreamError = upstreamError;
    // Claude 첫 스트림 이벤트를 받기 전에 난 오류(HTTP 오류·연결 실패)면 true. 예약을 전부 돌려준다(claude-client.mjs).
    this.beforeStream = beforeStream;
  }
}
