import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const title = String(body?.title ?? '').trim();
    const url = String(body?.url ?? '').trim();
    const memo = String(body?.memo ?? '').trim();

    if (!title) {
      return NextResponse.json(
        { error: '問題集タイトルを入力してください' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from('workbooks')
      .update({ title, url, memo })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ workbook: data });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: '更新処理でエラーが発生しました' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const { data: existingLogs, error: logCheckError } = await supabase
      .from('session_logs')
      .select('id')
      .eq('workbook_id', id)
      .limit(1);

    if (logCheckError) {
      return NextResponse.json({ error: logCheckError.message }, { status: 500 });
    }

    if (existingLogs && existingLogs.length > 0) {
      return NextResponse.json(
        { error: '問題集記録が存在するため削除できません' },
        { status: 409 }
      );
    }

    const { error: statusDeleteError } = await supabase
      .from('user_workbook_statuses')
      .delete()
      .eq('workbook_id', id);

    if (statusDeleteError) {
      return NextResponse.json(
        { error: statusDeleteError.message },
        { status: 500 }
      );
    }

    const { error: deleteError } = await supabase
      .from('workbooks')
      .delete()
      .eq('id', id);

    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: '削除処理でエラーが発生しました' },
      { status: 500 }
    );
  }
}