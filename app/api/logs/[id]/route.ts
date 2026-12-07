import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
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
        { error: '管理者パスコードが正しくありません' },
        { status: 401 }
      );
    }

    const { error } = await supabase.from('session_logs').delete().eq('id', id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, deletedId: id });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: '削除処理でエラーが発生しました' }, { status: 500 });
  }
}