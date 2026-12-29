export default async function handler(req, res) {
  // السماح بالاتصال من Claude وأي عميل MCP (CORS)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Session-Id');

  // الرد على طلبات الفحص المبدئي
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // بروتوكول Streamable HTTP MCP يعتمد على POST
  if (req.method !== 'POST') {
    return res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. Use POST for MCP requests.'
      },
      id: null
    });
  }

  try {
    const body = req.body || {};
    const { jsonrpc, id, method, params } = body;

    if (jsonrpc !== '2.0' || !method) {
      return res.status(400).json({
        jsonrpc: '2.0',
        error: {
          code: -32600,
          message: 'Invalid JSON-RPC 2.0 request'
        },
        id: id ?? null
      });
    }

    // 1. مصافحة الاتصال الأولى (Initialize)
    if (method === 'initialize') {
      return res.status(200).json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: {
            tools: {}
          },
          serverInfo: {
            name: 'arabic-humanizer-mcp',
            version: '1.0.0'
          }
        }
      });
    }

    // 2. إشعار اكتمال التهيئة (لا يحتاج رد ببيانات)
    if (method === 'notifications/initialized') {
      return res.status(202).end();
    }

    // 3. فحص الاتصال (Ping)
    if (method === 'ping') {
      return res.status(200).json({
        jsonrpc: '2.0',
        id,
        result: {}
      });
    }

    // 4. عرض قائمة الأدوات المتاحة لـ Claude
    if (method === 'tools/list') {
      return res.status(200).json({
        jsonrpc: '2.0',
        id,
        result: {
          tools: [
            {
              name: 'humanize_arabic_text',
              description:
                'أنسنة النصوص العربية وإزالة الأسلوب الآلي، وتحويلها إلى اللهجات العربية المختلفة (فصحى، سعودية، مصرية، شامية، خليجية، يمنية، مغربية) بنبرات متعددة.',
              inputSchema: {
                type: 'object',
                properties: {
                  text: {
                    type: 'string',
                    description: 'النص العربي المراد أنسنته أو تحويل لهجته (الحد الأقصى 5000 حرف).'
                  },
                  mode: {
                    type: 'string',
                    enum: ['humanize', 'dialect', 'both'],
                    description: 'الوضع: humanize للأنسنة، dialect لتحويل اللهجة، both للاثنين معاً.'
                  },
                  dialect: {
                    type: 'string',
                    enum: ['msa', 'saudi', 'egyptian', 'levantine', 'gulf', 'yemeni', 'moroccan'],
                    description: 'اللهجة المطلوبة: msa فصحى، saudi سعودية، egyptian مصرية، levantine شامية، gulf خليجية، yemeni يمنية، moroccan مغربية.'
                  },
                  tone: {
                    type: 'string',
                    enum: ['natural', 'professional', 'friendly', 'marketing'],
                    description: 'النبرة: natural طبيعية، professional احترافية، friendly ودودة، marketing تسويقية.'
                  }
                },
                required: ['text']
              }
            }
          ]
        }
      });
    }

    // 5. تنفيذ الأداة عند استدعائها من Claude
    if (method === 'tools/call') {
      const toolName = params?.name;
      const args = params?.arguments || {};

      if (toolName !== 'humanize_arabic_text') {
        return res.status(200).json({
          jsonrpc: '2.0',
          id,
          error: {
            code: -32601,
            message: `Unknown tool: ${toolName}`
          }
        });
      }

      const {
        text,
        mode = 'humanize',
        dialect = 'msa',
        tone = 'natural'
      } = args;

      if (!text || typeof text !== 'string' || text.trim().length === 0) {
        return res.status(200).json({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: 'خطأ: يرجى تمرير نص عربي غير فارغ.' }]
          }
        });
      }

      if (text.length > 5000) {
        return res.status(200).json({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: 'خطأ: النص طويل جداً، الحد الأقصى 5000 حرف.' }]
          }
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(200).json({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: 'خطأ في السيرفر: مفتاح GEMINI_API_KEY غير مضاف.' }]
          }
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

      const prompt = `أنت خبير لغة عربية وصياغة محتوى بشري ومحترف في اللهجات العربية.
المهمة: ${taskInstruction}

قواعد صارمة جداً:
1. ممنوع التلخيص أو الاختصار أو حذف أي جملة أو بداية أو نهاية من النص الأصلي.
2. أعد صياغة كل فقرة وكل فكرة بالكامل من أول كلمة إلى آخر كلمة، وحافظ على نفس طول النص تقريباً وترتيب فقراته.
3. لا تخترع حقائق جديدة، ولا تضف أي مقدمات أو شروحات مثل "إليك النص المعدل:".
4. أرجع النص النهائي الكامل فقط ومباشرة.

النص الأصلي:
"""
${text.trim()}
"""`;

      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`;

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
        return res.status(200).json({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: data?.error?.message || 'حدث خطأ أثناء الاتصال بـ Gemini API'
              }
            ]
          }
        });
      }

      const resultText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

      return res.status(200).json({
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: resultText || 'لم يتم إرجاع نص من النموذج.'
            }
          ]
        }
      });
    }

    // أي أمر غير معروف
    return res.status(200).json({
      jsonrpc: '2.0',
      id,
      error: {
        code: -32601,
        message: `Method not found: ${method}`
      }
    });
  } catch (error) {
    return res.status(500).json({
      jsonrpc: '2.0',
      error: {
        code: -32603,
        message: 'Internal server error: ' + error.message
      },
      id: null
    });
  }
}
