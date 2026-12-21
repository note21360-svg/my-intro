// 제목 글씨체: 고운바탕 (구글 글씨체, 빌드할 때 받아서 앱과 같이 배포된다). 홈과 로그인 화면이 같이 쓴다.
import { Gowun_Batang } from "next/font/google";

export const titleFont = Gowun_Batang({ weight: "700", subsets: ["latin"], display: "swap", preload: false });
