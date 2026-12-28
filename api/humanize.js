export default async function handler(req, res) {
  // السماح باستخدام الـ API من أي موقع أو تطبيق خارجي (CORS)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  // الرد على طلبات الفحص المبدئي للمتصفح
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // التأكد أن الطلب من نوع POST فقط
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

    // التأكد من وجود نص
    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'يرجى إدخال نص عربي للمعالجة'
      });
    }

    // حد أقصى لطول النص لحماية الخدمة المجانية
    if (text.length > 5000) {
      return res.status(400).json({
        success: false,
        error: 'النص طويل جداً، الحد الأقصى 5000 حرف'
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({
        success: false,
        error: 'مفتاح GEMINI_API_KEY غير مضاف في إعدادات Vercel'
      });
    }

    // قاموس اللهجات
    const dialectsMap = {
      msa: 'العربية الفصحى المعاصرة السلسة والطبيعية (بدون تكلف أو تعقيد)',
      saudi: 'اللهجة السعودية البيضاء الطبيعية والمفهومة',
      egyptian: 'اللهجة المصرية العامية الطبيعية والسلسة',
      levantine: 'اللهجة الشامية الطبيعية (سوري/لبناني/أردني مفهوم)',
      gulf: 'اللهجة الخليجية البيضاء الطبيعية',
      yemeni: 'اللهجة اليمنية البيضاء الطبيعية والمفهومة',
      moroccan: 'اللهجة المغربية المبسطة والمفهومة'
    };

    // قاموس النبرة
    const tonesMap = {
      natural: 'طبيعية وبشرية وعفوية',
      professional: 'احترافية ومهنية ومقنعة',
      friendly: 'ودودة وقريبة من القارئ',
      marketing: 'تسويقية جذابة وتحفز على التفاعل'
    };

    const selectedDialect = dialectsMap[dialect] || dialectsMap.msa;
    const selectedTone = tonesMap[tone] || tonesMap.natural;

    // بناء التعليمات الدقيقة للذكاء الاصطناعي
    let taskInstruction = '';
    if (mode === 'humanize') {
      taskInstruction = `أعد صياغة النص التالي وأنسنته بالكامل ليبدو وكأنه مكتوب بقلم كاتب عربي محترف، وتخلص تماماً من الأسلوب الآلي والرتيب والعبارات المكررة للذكاء الاصطناعي (مثل: في الختام، علاوة على ذلك، يُعد، من الجدير بالذكر). اجعل اللغة: ${selectedDialect}، وبنبرة: ${selectedTone}.`;
    } else if (mode === 'dialect') {
      taskInstruction = `حوّل النص التالي بدقة إلى ${selectedDialect}، مع الحفاظ التام على المعنى الأصلي وجعله طبيعياً وكأنه صادر من متحدث أصلي للهجة، وبنبرة: ${selectedTone}.`;
    } else {
      taskInstruction = `أنسن النص التالي وتخلص من أي أسلوب آلي، وحوّله إلى ${selectedDialect} بنبرة ${selectedTone} بحيث يبدو طبيعياً وبشرياً 100%.`;
    }

    const prompt = `أنت خبير لغة عربية وصياغة محتوى بشري ومحترف في اللهجات العربية.
المهمة: ${taskInstruction}

قواعد صارمة:
1. حافظ على المعنى والمعلومات الأصلية بدون اختراع حقائق جديدة.
2. لا تضف أي مقدمات أو شروحات مثل "إليك النص المعدل:" أو "بالتأكيد".
3. أرجع النص النهائي فقط ومباشرة.

النص الأصلي:
"""
${text.trim()}
"""`;

    // الاتصال بـ Gemini API المجاني
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`;

    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: prompt }]
          }
        ],
        generationConfig: {
          temperature: 0.75,
          topP: 0.9
        }
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        error: data?.error?.message || 'حدث خطأ أثناء الاتصال بـ Gemini API'
      });
    }

    const resultText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

    if (!resultText) {
      return res.status(500).json({
        success: false,
        error: 'لم يتم إرجاع نص من النموذج، حاول مرة أخرى'
      });
    }

    return res.status(200).json({
      success: true,
      result: resultText,
      meta: {
        mode,
        dialect,
        tone
      }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: 'حدث خطأ غير متوقع في السيرفر: ' + error.message
    });
  }
}
