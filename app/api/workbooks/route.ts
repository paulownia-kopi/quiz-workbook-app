import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { title, url = '', memo = '', created_by } = body;

    if (!title || !created_by) {
      return NextResponse.json(
        { error: 'タイトルと登録者が必要です' },
        { status: 400 }
      );
    }

    const id = `wb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const cleanTitle = String(title).trim();
    const cleanUrl = String(url).trim();

    const { data: workbook, error: insertError } = await supabase
      .from('workbooks')
      .insert({
        id,
        title: cleanTitle,
        url: cleanUrl,
        memo: String(memo).trim(),
        created_by,
        is_completed: false,
        is_hidden: false,
      })
      .select()
      .single();

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    // Discord 新着通知Webhookへ送信（問題集タイトルとURLのみ）
    const webhookUrl = process.env.DISCORD_WEBHOOK_NEW_WORKBOOK_URL;
    let discordWarning: string | null = null;

    if (webhookUrl) {
      const lines = [`📘 **${workbook.title}**`];
      if (workbook.url) {
        lines.push(workbook.url);
      }

      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: lines.join('\n') }),
      });

      if (!res.ok) {
        discordWarning = `Discord新着通知の送信に失敗しました（HTTP ${res.status}）`;
      }
    } else {
      discordWarning = 'DISCORD_WEBHOOK_NEW_WORKBOOK_URL が未設定です';
    }

    return NextResponse.json({ workbook, discordWarning }, { status: 201 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'サーバーエラーが発生しました' }, { status: 500 });
  }
}