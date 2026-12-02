// 관리자 휴대폰 알림 업무 API(/push-subscriptions, 설계서 23장 푸시 절). 접수함 화면만 부른다.
// 세션·보안 토큰·응답 봉투 해석은 손님 화면과 같은 work-customers-client.ts를 쓴다.
// 구독 주소(endpoint)는 서버로만 보내고 브라우저 저장소·화면 주소·로그에 남기지 않는다.
import { readWorkData, writeWorkData } from "./work-customers-client";

export interface PushState { enabled: boolean; count: number; publicKey: string | null }
export interface PushCount { count: number }
export interface PushTestResult { sent: number; removed: number; failed: number; count: number }

export const readPushState = () => readWorkData<PushState>("/push-subscriptions");
export const addPushDevice = (endpoint: string) => writeWorkData<PushCount>("/push-subscriptions", "POST", { endpoint });
export const removePushDevice = (endpoint: string) => writeWorkData<PushCount>("/push-subscriptions", "DELETE", { endpoint });
export const sendTestPush = () => writeWorkData<PushTestResult>("/push-subscriptions/test", "POST", {});
