// دالة ذكية لتقسيم النصوص الطويلة إلى أجزاء متناسقة بدون قطع الكلمات
function splitTextIntoChunks(text, maxChunkSize = 2000) {
  const paragraphs = text.split(/\n+/);
  const chunks = [];
  let currentChunk = '';

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if ((currentChunk + '\n\n' + trimmed).length <= maxChunkSize) {
      currentChunk = currentChunk ? currentChunk + '\n\n' + trimmed : trimmed;
    } else {
      if (currentChunk) chunks.push(currentChunk);

      if (trimmed.length <= maxChunkSize) {
        currentChunk = trimmed;
      } else {
        const sentences = trimmed.split(/(?<=[.!?؟،])\s+/);
        let temp = '';
        for (const sentence of sentences) {
          if ((temp + ' ' + sentence).length <= maxChunkSize) {
            temp = temp ? temp + ' ' + sentence : sentence;
          } else {
            if (temp) chunks.push(temp);
            temp = sentence;
          }
        }
        currentChunk = temp;
      }
    }
  }

  if (currentChunk) chunks.push(currentChunk);
  return chunks;
}

// دالة مساعدة لإرسال الجزء لـ Gemini مع إعادة المحاولة تلقائياً إذا فشل
async function processChunkWithRetry(geminiUrl, prompt, originalChunk, retries = 2) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.75,
            topP: 0.9,
            maxOutputTokens: 8192
          }
        })
      });

      const data = await response.json();

      if (!response.ok) {
        if (attempt < retries) continue;
        // إذا فشلت كل المحاولات، نرجع الجزء الأصلي كما هو ولا نحذفه
        return { text: originalChunk, fallback: true };
      }

      const resultPart = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

      if (resultPart && resultPart.length > 0) {
        return { text: resultPart, fallback: false };
      }
    } catch (err) {
      if (attempt < retries) continue;
    }
  }

  // ضمان عدم ضياع أي فقرة أبداً
  return { text: originalChunk, fallback: true };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      error: 'يرجى إرسال الطلب باستخدام POST فقط'
    });
  }

  try {
    const {
      text,
      mode = 'humanize',
      dialect = 'msa',
      tone = 'natural'
    } = req.body || {};

    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'يرجى إدخال نص عربي للمعالجة'
      });
    }

    if (text.length > 15000) {
      return res.status(400).json({
        success: false,
        error: 'النص طويل جداً، الحد الأقصى 15,000 حرف'
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({
        success: false,
        error: 'مفتاح GEMINI_API_KEY غير مضاف في إعدادات Vercel'
      });
    }

    const dialectsMap = {
      msa: 'العربية الفصحى المعاصرة السلسة والطبيعية (بدون تكلف أو تعقيد)',
      saudi: 'اللهجة السعودية البيضاء الطبيعية والمفهومة',
      egyptian: 'اللهجة المصرية العامية الطبيعية والسلسة',
      levantine: 'اللهجة الشامية الطبيعية (سوري/لبناني/أردني مفهوم)',
      gulf: 'اللهجة الخليجية البيضاء الطبيعية',
      yemeni: 'اللهجة اليمنية البيضاء الطبيعية والمفهومة',
      moroccan: 'اللهجة المغربية المبسطة والمفهومة'
    };

    const tonesMap = {
      natural: 'طبيعية وبشرية وعفوية',
      professional: 'احترافية ومهنية ومقنعة',
      friendly: 'ودودة وقريبة من القارئ',
      marketing: 'تسويقية جذابة وتحفز على التفاعل'
    };

    const selectedDialect = dialectsMap[dialect] || dialectsMap.msa;
    const selectedTone = tonesMap[tone] || tonesMap.natural;

    let taskInstruction = '';
    if (mode === 'humanize') {
      taskInstruction = `أعد صياغة النص التالي وأنسنته بالكامل ليبدو وكأنه مكتوب بقلم كاتب عربي محترف، وتخلص من الأسلوب الآلي والرتيب والعبارات المكررة للذكاء الاصطناعي. اجعل اللغة: ${selectedDialect}، وبنبرة: ${selectedTone}.`;
    } else if (mode === 'dialect') {
      taskInstruction = `حوّل النص التالي بدقة إلى ${selectedDialect}، مع الحفاظ التام على المعنى الأصلي وجعله طبيعياً وكأنه صادر من متحدث أصلي للهجة، وبنبرة: ${selectedTone}.`;
    } else {
      taskInstruction = `أنسن النص التالي وتخلص من أي أسلوب آلي، وحوّله إلى ${selectedDialect} بنبرة ${selectedTone} بحيث يبدو طبيعياً وبشرياً 100%.`;
    }

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`;

    const chunks = splitTextIntoChunks(text.trim(), 2000);
    const processedChunks = [];
    let fallbackCount = 0;

    for (const chunk of chunks) {
      const prompt = `أنت خبير لغة عربية وصياغة محتوى بشري ومحترف في اللهجات العربية.
المهمة: ${taskInstruction}

قواعد صارمة جداً:
1. ممنوع التلخيص أو الاختصار أو حذف أي جملة أو فقرة أو رقم من النص.
2. أعد صياغة كل فقرة وكل فكرة بالكامل من أول كلمة إلى آخر كلمة بنفس الطول تقريباً وبنفس الترتيب.
3. لا تخترع حقائق جديدة، ولا تضف أي مقدمات أو شروحات مثل "إليك النص المعدل:".
4. أرجع النص النهائي الكامل فقط ومباشرة.

النص الأصلي:
"""
${chunk}
"""`;

      const result = await processChunkWithRetry(geminiUrl, prompt, chunk, 2);
      processedChunks.push(result.text);
      if (result.fallback) fallbackCount++;
    }

    const finalResult = processedChunks.join('\n\n').trim();

    if (!finalResult) {
      return res.status(500).json({
        success: false,
        error: 'لم يتم إرجاع نص من النموذج، حاول مرة أخرى'
      });
    }

    return res.status(200).json({
      success: true,
      result: finalResult,
      meta: {
        mode,
        dialect,
        tone,
        chunksProcessed: chunks.length,
        fallbackChunks: fallbackCount
      }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'حدث خطأ غير متوقع في السيرفر: ' + error.message
    });
  }
}
