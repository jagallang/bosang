/** 정적 내보내기: site/out → dist/ (퀴즈앱은 dist/app/) */
// BASE_PATH: 하위 경로에 올릴 때(예 /bosang/preview). 비우면 도메인 루트
const basePath = (process.env.BASE_PATH || '').replace(/\/$/, '');
export default {
  output: 'export',
  basePath,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  trailingSlash: true,
  images: { unoptimized: true },
};
