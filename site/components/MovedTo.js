'use client';
// 예전 관리자 주소(/auction/ 등) → 보상투자(/invest/)의 해당 탭으로 옮긴다
import { useEffect } from 'react';
import Link from 'next/link';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || '';

export default function MovedTo({ tab, name }) {
  useEffect(() => { window.location.replace(`${BASE}/invest/#${tab}`); }, [tab]);
  return <p>{name} 화면은 <Link href={`/invest/#${tab}`}>보상투자</Link>의 {name} 탭으로 옮겼습니다. 바로 넘어가지 않으면 링크를 누르세요.</p>;
}
