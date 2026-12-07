import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      workbook_id,
      end_point,
      participant_ids = [],
      is_finished_here = false,
    } = body;

    if (!workbook_id || !end_point) {
      return NextResponse.json(
        { error: '問題集と終了地点が必要です' },
        { status: 400 }
      );
    }

    const participants = Array.isArray(participant_ids)
      ? participant_ids.map(String)
      : [];
    const finished = Boolean(is_finished_here);
    const cleanEndPoint = String(end_point).trim();
    const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const { data: log, error: logError } = await supabase
      .from('session_logs')
      .insert({
        id,
        workbook_id,
        end_point: cleanEndPoint,
        participant_ids: participants,
        is_finished_here: finished,
      })
      .select()
      .single();

    if (logError) {
      return NextResponse.json({ error: logError.message }, { status: 500 });
    }

    if (finished) {
      const { error: updateError } = await supabase
        .from('workbooks')
        .update({ is_completed: true })
        .eq('id', workbook_id);

      if (updateError) {
        return NextResponse.json({ error: updateError.message }, { status: 500 });
      }
    }

    const { data: wb } = await supabase
      .from('workbooks')
      .select('title, url')
      .eq('id', workbook_id)
      .maybeSingle();

    const webhookUrl = process.env.DISCORD_WEBHOOK_LOG_URL;
    let discordWarning: string | null = null;

    if (webhookUrl) {
      const lines = [
        `📝 **${wb?.title ?? workbook_id}**`,
        `終了地点: ${log.end_point}`,
      ];
      if (finished) {
        lines.push('読切');
      }
      if (wb?.url) {
        lines.push(wb.url);
      }

      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: lines.join('\n') }),
      });

      if (!res.ok) {
        discordWarning = `Discordログ通知の送信に失敗しました（HTTP ${res.status}）`;
      }
    } else {
      discordWarning = 'DISCORD_WEBHOOK_LOG_URL が未設定です';
    }

    return NextResponse.json({ log, discordWarning }, { status: 201 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'サーバーエラーが発生しました' }, { status: 500 });
  }
}