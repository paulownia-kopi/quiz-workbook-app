import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const passcode = String(body?.passcode ?? '');
    const expectedPasscode = process.env.ADMIN_PASSCODE;

    if (!expectedPasscode) {
      return NextResponse.json(
        { error: 'サーバー側に ADMIN_PASSCODE が設定されていません' },
        { status: 500 }
      );
    }

    if (!passcode || passcode !== expectedPasscode) {
      return NextResponse.json(
        { error: 'パスコードが正しくありません' },
        { status: 401 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: '検証処理でエラーが発生しました' }, { status: 500 });
  }
}