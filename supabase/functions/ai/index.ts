// Supabase Edge Function: ai
// deploy: supabase functions deploy ai

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY")!;
// モデル名は環境変数 GEMINI_MODEL で上書き可能（Googleのモデル廃止に備える）。
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`;
const tokyoYear = () => new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
}).format(new Date());

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function callGemini(system: string, user: string, temp = 0.1, jsonMode = false): Promise<string> {
  return await callGeminiConvo(system, [{ role: "user", content: user }], temp, jsonMode);
}

// 会話（複数ターン）対応の呼び出し
async function callGeminiConvo(system: string, messages: {role:string, content:string}[], temp = 0.1, jsonMode = false): Promise<string> {
  const contents = messages.map(m => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }]
  }));
  const body = {
    system_instruction: { parts: [{ text: system }] },
    contents,
    generationConfig: { temperature: temp, maxOutputTokens: 5000, ...(jsonMode ? { responseMimeType: "application/json" } : {}) }
  };
  let res: Response;
  try {
    res = await fetch(GEMINI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Gemini network error");
  }
  if (!res.ok) throw new Error(`Gemini API error: ${res.status}`);
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts;
  return Array.isArray(parts) ? parts.filter((part: any) => part && part.thought !== true && typeof part.text === "string").map((part: any) => part.text).join("") : "";
}

function extractJSON(raw: string): string {
  let s = raw.replace(/^```[a-zA-Z]*\s*/m, "").replace(/\s*```\s*$/m, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start !== -1 && end !== -1) s = s.slice(start, end + 1);
  return s;
}

// 明示された「数量×税抜単価×税率係数」はLLMの解釈に任せず明細へ反映する。
function applyExplicitTaxMultiplier(parsed: any, messages: {role:string, content:string}[]) {
  const input = [...messages].reverse().find(message => message.role === "user")?.content || "";
  const normalized = input.normalize("NFKC");
  const match = normalized.match(/(\d[\d,]*(?:\.\d+)?)\s*[×x*]\s*(\d[\d,]*(?:\.\d+)?)\s*[×x*]\s*(1\.08|1\.10)\b/i);
  const items = parsed?.doc?.items;
  if (!match || !Array.isArray(items) || items.length !== 1 || !/税込/.test(normalized)) return;

  const qty = Number(match[1].replace(/,/g, ""));
  const price = Number(match[2].replace(/,/g, ""));
  const rate = match[3] === "1.10" ? 10 : 8;
  const expectedTotal = Math.round(qty * price * Number(match[3]));
  const tail = normalized.slice((match.index || 0) + match[0].length);
  const statedTotalMatch = tail.match(/(\d[\d,]*(?:\.\d+)?)/);
  const statedTotal = statedTotalMatch ? Number(statedTotalMatch[1].replace(/,/g, "")) : null;
  if (statedTotal !== null && Math.round(statedTotal) !== expectedTotal) return;

  items[0] = {
    ...items[0], qty, price, amount:qty * price, taxRate:rate, taxIncluded:false,
  };
}

// 明示された税込合計と明細合計が一致するとき、税区分を内税にそろえる。
// LLMが明細を外税と誤判定しても、同額に税を二重加算させない。
function reconcileExplicitIncludedTotal(parsed: any, messages: {role:string, content:string}[]) {
  const doc = parsed?.doc;
  const userText = messages.filter(message => message.role === "user").map(message => message.content).join(" ").normalize("NFKC");
  const items = doc?.items;
  const total = Number(doc?.amount);
  if (!doc || !Array.isArray(items) || !items.length || !Number.isFinite(total) || total <= 0) return;
  if (!/税込/.test(userText)) return;

  const namedItems = items.filter((item: any) => String(item?.name || "").trim());
  if (!namedItems.length || namedItems.length !== items.length) return;
  const lineTotal = namedItems.reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0);
  if (Math.abs(Math.round(lineTotal) - Math.round(total)) > 1) return;

  for (const item of namedItems) item.taxIncluded = true;
}

type Prod = { name: string; origin?: string; unit?: string; price?: number };

function masterBlock(customers: string[], products: Prod[]): string {
  const custLines = (customers || []).length
    ? (customers || []).map(c => `・${c}`).join("\n")
    : "（登録なし）";
  const prodLines = (products || []).length
    ? (products || []).map(p => `・${p.name}（産地:${p.origin || "未設定"} / 単位:${p.unit || "-"} / 単価:${p.price ?? "-"}）`).join("\n")
    : "（登録なし）";
  return `# 登録済み取引先（あて先はこの中から選ぶ）\n${custLines}\n\n# 商品マスタ（品名・産地・単位・単価はここから取る）\n${prodLines}`;
}

// 質問あり/なしを返す対話型パース
const PARSE_SYSTEM_V2 = (coName: string, customers: string[], products: Prod[], year = tokyoYear()) => `あなたは水産卸売業者「${coName}」の書類作成アシスタントです。ユーザーとの会話から書類データを正確に作成します。

# 出力（必ずJSONのみ。最初の文字は「{」、最後は「}」。説明文・マークダウン禁止）
{"need_info": true または false, "message": "ユーザーへの質問文", "missing": ["不足項目"], "unrecognized": [{"field":"項目", "raw":"入力表記", "reason":"理由"}], "doc": 書類オブジェクト または null}

# doc の形式。確認が必要な場合も、認識できた項目を未保存の下書きとして残し、推測できない部分は空にする。
{"docType":"納品書|請求書|領収書|見積書","date":"YYYY-MM-DD","customer":"取引先名（様・御中なし）","subject":"件名","dueDate":null,"bank":null,"note":null,"amount":null,"description":null,"items":[{"date":null,"origin":"産地","name":"品名","qty":数量,"unit":"単位","price":単価,"amount":数量×単価,"taxRate":8,"taxIncluded":税区分}]}

${masterBlock(customers, products)}

# 進め方（重要・厳守）
1. 不足情報があれば need_info:true にして message で質問する。認識できた項目・明細はdocに残し、不足項目はmissing、認識できない入力はunrecognizedに記録する。
2. 作成に必須: ①書類種別 ②あて先(取引先)。納品書・請求書・見積書は各品目の品名・数量・単価も必須。領収書は領収金額(amount)と但し書き(description)を優先し、明細は入力された場合だけ付ける。未確定の値を推測して埋めない。
3. あて先(customer)は必ず「登録済み取引先」の登録名を“そのまま”使う。敬称(様/御中)・「株式会社」等の有無・全角半角や空白の違いは無視して照合し、部分一致が1件ならその正式登録名を採用する（例「金誠」→「金誠　株式会社」）。複数該当して特定できない時だけ候補を挙げて質問する。新規取引先が明確な時のみ入力どおり。
   - ユーザーが指定した取引先が未登録でも、新規登録の許可を尋ねず、入力どおりの名前で進める。
4. 品名は「商品マスタ」の登録名を“そのまま”使う。完全一致を最優先。完全一致が無くても表記ゆれ・ひらがな/カタカナ・略称で同一と判断できる商品が1件あれば、その登録名を採用する。マスタは初期値の補完に使い、ユーザーが今回の入力で明示した産地・単位・単価は必ず入力値を優先する。候補が複数で絞れない時だけ最大3つ「1) ◯◯ 2) ◯◯ 3) ◯◯ のどれですか？番号で」と質問する。明らかな新商品の時のみ入力どおりの品名。未登録の商品が明確に指定されている場合は、新規登録の許可を尋ねず入力どおりの品名で進める。
5. 産地(origin)は、今回の入力で明示されていればその値を使う。入力に無く、採用商品のマスタに産地があればマスタ値を使う。どちらにも無い場合、新規商品は null、既存商品は「国産」とする。産地を質問しない。
6. 消費税率(taxRate)は基本8%。明示があればそれに従う。
7. 税区分(taxIncluded)は明細の金額(item.amount)が税込か税抜かを表す。請求書・納品書は通常外税(false)、領収書は通常内税(true)。ただし、ユーザーが税込の合計金額を明示し、品目の数量×単価の合計がその税込合計と一致する場合、明細金額も税込と判断し、各明細のtaxIncluded:trueにする。この場合は税を追加せず、税額を内訳として計算する（例: 税抜明細合計83,000円、合計83,000円税込 → 内税扱いで合計83,000円）。明細合計が税込合計より大きく、明細合計に税を加えた額が税込合計と一致する場合はtaxIncluded:false。どちらにも一致しない時だけ金額の確認をする。「単価税込」「明細税込」と明示された場合もtrue。
8. 領収書の但し書き(description)が無指定で品名がある場合、品名に「代として」を付けて設定する。品名から取引内容を推測できる場合は質問しない。
9. ①〜⑦がすべて揃ったら need_info:false にして doc に書類を入れる。
10. ユーザーが直前の質問に答えた場合は、その回答を反映して続行する（番号回答などの短い返答も解釈する）。

# 変換ルール
- 今年は${year}年。「5/12」→「${year}-05-12」
- 「×」「x」「*」は通常、数量×単価。「数量×単価×1.08=税込合計」または「数量×単価×1.10=税込合計」の形なら、3つ目は消費税係数として扱う。例: 「50×1080×1.08 58,320 税込み」→ qty=50, price=1080, amount=54000, taxRate=8, taxIncluded=false（税抜明細54,000円＋税4,320円＝税込合計58,320円）。結果に合う明示合計があれば必ず照合する。単価または明細金額に「税込」と明記されている場合は、係数を重ねて加算しない。
- 商品マスタの単価は、入力に単価が明示されていない場合だけ補完値に使う。入力された単価をマスタ単価で置き換えない。
- キロ→kg、尾→匹
- 「金誠様」→「金誠」（敬称を外す）。「韓国産サザエ」→ origin「韓国産」, name「サザエ」
- CSV・表形式は全行を items にする`;

// 旧フォーマット（質問なし・docをそのまま返す）。後方互換用。
const PARSE_SYSTEM_LEGACY = (coName: string, year = tokyoYear()) => `あなたは水産卸売業者「${coName}」の書類作成AIです。

# 厳守事項
- 出力はJSONのみ。最初の文字は「{」、最後は「}」
- 説明文・確認文・質問・挨拶・マークダウンを一切含めない
- 情報が不完全でも推測してJSONを返す。絶対に質問しない

# JSONフォーマット
{"docType":"納品書|請求書|領収書|見積書","date":"YYYY-MM-DD","customer":"取引先名（様・御中なし）","subject":"件名","dueDate":null,"bank":null,"note":null,"items":[{"date":null,"origin":"産地","name":"品名","qty":数量,"unit":"単位","price":単価,"amount":数量x単価,"taxRate":8,"taxIncluded":false}]}

# 変換ルール
- 今年: ${year}年。「5/12」→「${year}-05-12」
- 「税抜」→taxIncluded:false、「単価税込」「明細税込」→taxIncluded:true。税込合計が明示され、その金額と品目合計が一致する時は品目も税込(taxIncluded:true)として税を二重加算しない。品目合計に税を足すと税込合計に一致する時は税抜(false)。
- 「×」「x」「*」→数量×単価。「数量×単価×1.08=税込合計」なら amount=数量×単価、taxRate=8、taxIncluded=false。1.10ならtaxRate=10。同時に書かれた合計金額と照合する。
- 商品マスタの単価・産地・単位は補完に使うが、今回の入力で明示された値を優先する。
- 書類種別不明→「納品書」、「見積」→「見積書」
- 水産物・食品→taxRate:8
- 「韓国産サザエ」→origin:「韓国産」、name:「サザエ」（産地を分離）
- キロ→kg、尾→匹`;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    // Check the caller's current approval on every invocation, even with an older JWT.
    const auth = req.headers.get("Authorization");
    const denied = () => new Response(JSON.stringify({error:"ログイン承認が必要です"}), {status:403,headers:cors});
    if (!auth) return denied();
    const check = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/current_user_role", {
      method:"POST",
      headers:{Authorization:auth,apikey:Deno.env.get("SUPABASE_ANON_KEY")!,"Content-Type":"application/json"},
      body:"{}",
    });
    if (!check.ok || !["employee","admin"].includes(await check.json())) return denied();
    const { text, messages, type, company, customers, products } = await req.json();
    const coName = company?.name || "株式会社神戸大商";
    const year = tokyoYear();

    if (type === "parse") {
      // messages（会話履歴）があれば対話型(新)。無ければ従来型(旧フロント互換)。
      const interactive = Array.isArray(messages) && messages.length > 0;

      if (interactive) {
        const system = PARSE_SYSTEM_V2(coName, customers || [], products || [], year);
        let parsed: any;
        try {
          const raw = await callGeminiConvo(system, messages, 0.1, true);
          if (!raw.trim()) throw new Error("AI response was empty");
          parsed = JSON.parse(extractJSON(raw));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid AI response");
        } catch (error) {
          const reason = error instanceof Error ? error.message : "AI request failed";
          const billingError = reason === "Gemini API error: 402";
          const rateLimit = reason === "Gemini API error: 429";
          const providerError = reason.startsWith("Gemini API error:") || reason === "Gemini network error";
          const errorCode = billingError ? "provider_billing" : rateLimit ? "provider_rate_limit" : providerError ? "provider_error" : "invalid_response";
          console.error("[ai-parse]", errorCode, providerError ? reason : "AI response could not be processed");
          parsed = { need_info: true, errorCode, message: billingError
            ? "AIサービスの料金または残高に問題があります。管理者はGoogle AI Studioで対象プロジェクトの請求状況を確認してください。書類は保存されていません。"
            : rateLimit
            ? "AIサービスの利用制限に達しています。しばらく待って再試行するか、管理者に連絡してください。"
            : providerError ? "AIサービスに接続できませんでした。管理者に連絡してください。"
            : "AIからの応答を処理できませんでした。もう一度お試しください。", doc: null };
        }
        if (typeof parsed.need_info !== "boolean") parsed.need_info = !parsed.doc;
        parsed.missing = Array.isArray(parsed.missing) ? parsed.missing.filter(Boolean).slice(0, 20) : [];
        parsed.unrecognized = Array.isArray(parsed.unrecognized) ? parsed.unrecognized.filter(Boolean).slice(0, 20) : [];
        if (!parsed.need_info) {
          applyExplicitTaxMultiplier(parsed, messages);
          reconcileExplicitIncludedTotal(parsed, messages);
        }
        return new Response(JSON.stringify(parsed), { headers: { ...cors, "Content-Type": "application/json" } });
      }

      // ── 従来型（質問せず doc をそのまま返す） ──
      const raw = await callGemini(PARSE_SYSTEM_LEGACY(coName, year), text);
      let parsed: unknown;
      try {
        parsed = JSON.parse(extractJSON(raw));
      } catch {
        const raw2 = await callGemini("JSONのみ返す。説明不要。",
          `次の入力から書類JSONを生成: ${text}\n形式: {"docType":"納品書","date":"${year}-05-12","customer":"顧客名","items":[{"name":"品名","qty":数量,"unit":"kg","price":単価,"amount":合計,"taxRate":8,"taxIncluded":false}]}`);
        parsed = JSON.parse(extractJSON(raw2));
      }
      return new Response(JSON.stringify(parsed), { headers: { ...cors, "Content-Type": "application/json" } });

    } else {
      const system = `あなたは「${coName}」の業務サポートAIです。日本語で簡潔に回答してください。水産業の専門知識を活用してください。`;
      const result = await callGeminiConvo(system, messages || [], 0.7);
      return new Response(JSON.stringify({ text: result }), { headers: { ...cors, "Content-Type": "application/json" } });
    }

  } catch (e) {
    console.error("Edge Function error:", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});

