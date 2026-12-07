const axios = require('axios');
const { io } = require('socket.io-client');

const ROSPATENT_BASE_URL = "https://searchplatform.rospatent.gov.ru";
const TARGET_PAGE = `${ROSPATENT_BASE_URL}/trademarks`;

const DEFAULT_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:151.0) Gecko/20100101 Firefox/151.0",
  "Origin": ROSPATENT_BASE_URL,
  "Referer": TARGET_PAGE,
  "Accept-Language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
};

async function getFreshCookies() {
  try {
    const response = await axios.get(TARGET_PAGE, {
      headers: { "User-Agent": DEFAULT_HEADERS["User-Agent"] },
      timeout: 5000
    });
        
    const rawCookies = response.headers['set-cookie'];
    if (!rawCookies) return '';
        
    // Собираем куки в единую строку формата "key=value; key2=value2"
    return rawCookies.map(cookie => cookie.split(';')[0]).join('; ');
  } catch (error) {
    console.error("Не удалось получить куки Роспатента, пробуем без них:", error.message);
    return '';
  }
}

function fetchRospatentData(searchQuery, page = 1, size = 10, cookies = '', applicant = null) {
    return new Promise((resolve, reject) => {
        const headers = { ...DEFAULT_HEADERS };
        if (cookies) {
            headers["Cookie"] = cookies;
        }

        const searchSocket = io(`${ROSPATENT_BASE_URL}/search`, {
            path: "/socket.io/",
            transports: ["websocket"],
            extraHeaders: headers,
            forceNew: true,
            timeout: 15000
        });

        const infoString = `62.32.93.221;undefined-undefined-undefined-undefined-undefined`;
        const encodedInfo = Buffer.from(infoString).toString('base64');

        searchSocket.on("connect", () => {
            // Динамически собираем объект фильтрации
            const filterObj = {};
            if (applicant) {
                filterObj["applicants"] = applicant; // Передаем чистую строку (например, "Юнилевер")
            }

            searchSocket.emit("send_task", {
                method: "POST",
                service_name: "esi-search",
                service_path: "/api/v1/search",
                params: { page: Number(page), size: Number(size) },
                data: {
                    query: {
                        data: {
                            search_query: searchQuery,
                            parameters: {
                                search_kind_id: "match",
                                data_sources: ["trademarks", "known_trademarks", "international_trademarks"],
                                stopwords: false,
                                word_delimiter: false
                            }
                        },
                        type: "search_letter"
                    },
                    filter: filterObj, // Передаем сформированный фильтр
                    info: encodedInfo,
                    oisType: "trademarks"
                }
            });
        });

        searchSocket.on("send_results", (data) => {
            searchSocket.close();
            resolve(data);
        });

        searchSocket.on("connect_error", (error) => {
            searchSocket.close();
            reject(new Error(`Роспатент WS Connect Error: ${error.message}`));
        });

        searchSocket.on("connect_timeout", () => {
            searchSocket.close();
            reject(new Error("Превышено время ожидания ответа от платформы Роспатента"));
        });
    });
}

/**
 * Сервисная функция для проверки массива торговых марок по правилам комплаенса
 * @param {Array<string>} trademarks - Список брендов из сертификата (например, ['red', 'green'])
 * @param {Array<string>} allowedApplicants - Список доверенных заявителей (например, ['Юнилевер', 'Unilever'])
 */
async function validateTrademarks(trademarks, allowedApplicants) {
    const report = [];
    const cookies = await getFreshCookies();

    // Приводим список доверенных заявителей к нижнему регистру для точного сравнения
    const allowedList = allowedApplicants.map(a => a.toLowerCase().trim());

    // Проходим по каждой торговой марке по очереди (или небольшими пачками)
    for (const brand of trademarks) {
        try {
            console.log(`Проверка торговой марки: "${brand}"...`);
            
            // Роспатент требует поисковый запрос, отправляем имя бренда
            const rawData = await fetchRospatentData(brand, 1, 20, cookies);
            const records = rawData.data || rawData.results || [];

            if (records.length === 0) {
                // Правило 1: Если торговая марка не найдена в Роспатенте — использовать можно
                report.push({
                    trademark: brand,
                    status: "ALLOWED",
                    reason: "Торговая марка не найдена в базе Роспатента"
                });
                continue;
            }

            // Проверяем, зарегистрирован ли бренд на кого-то из allowedApplicants
            let registeredToAllowedApplicant = false;
            let matchedHolderName = "";

            for (const record of records) {
                // Извлекаем имена владельцев/заявителей из ответа Роспатента
                // (обычно это строки или массивы в полях holders/applicants)
                const holder = (record.holders || record.applicants || "").toLowerCase();

                // Проверяем, содержится ли хоть один доверенный заявитель в строке правообладателя Роспатента
                const isMatch = allowedList.some(allowed => holder.includes(allowed));
                
                if (isMatch) {
                    registeredToAllowedApplicant = true;
                    matchedHolderName = record.holders || record.applicants;
                    break; // Нашли пересечение, дальше можно не искать
                }
            }

            if (registeredToAllowedApplicant) {
                // Правило 3: Найдена и зарегистрирована на нашего заявителя — использовать нельзя
                report.push({
                    trademark: brand,
                    status: "DENIED",
                    reason: `Торговая марка защищена правообладателем из списка доверенных лиц: "${matchedHolderName}"`
                });
            } else {
                // Правило 2: Найдена, но зарегистрирована не на нашего заявителя — использовать можно
                report.push({
                    trademark: brand,
                    status: "ALLOWED",
                    reason: "Торговая марка зарегистрирована на сторонних лиц, пересечений с вашими заявителями нет"
                });
            }

        } catch (error) {
            console.error(`Ошибка при проверке бренда ${brand}:`, error.message);
            report.push({
                trademark: brand,
                status: "ERROR",
                reason: `Не удалось проверить из-за ошибки сети: ${error.message}`
            });
        }

        // Небольшая задержка между сокетами (например, 300мс), чтобы Роспатент не посчитал это DDoS-атакой
        await new Promise(resolve => setTimeout(resolve, 300));
    }

    return report;
}

module.exports = {
     
  searchRospatent: async (req, res) => {
    try {
        // Забираем applicant из тела POST-запроса
        const { query = "", page = 1, size = 10, applicant = null } = req.body;

        // Валидация: должен быть либо текстовый запрос, либо указан заявитель
        if (!query && !applicant) {
            return res.status(400).json({ 
                success: false, 
                error: "Необходимо указать поисковый запрос (query) или заявителя (applicant)" 
            });
        }

        const cookies = await getFreshCookies();
        
        // Передаем applicant пятым параметром
        const rawData = await fetchRospatentData(query, page, size, cookies, applicant);

        return res.status(200).json({
            success: true,
            meta: {
                totalResult: rawData.totalResult,
                currentPage: rawData.currentPage,
                totalPages: rawData.totalPages,
                resultsPerPage: rawData.resultsPerPage
            },
            data: rawData.data || rawData.results || []
        });

    } catch (error) {
        console.error("Ошибка в контроллере Роспатента:", error.message);
        return res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
  },

  validRospatent: async (req, res) => {
    try {
        // Ожидаем на вход массив торговых марок и массив заявителей из сертификата
        const { trademarks, applicants } = req.body;

        if (!trademarks || !Array.isArray(trademarks) || trademarks.length === 0) {
            return res.status(400).json({ 
                success: false, 
                error: "Поле 'trademarks' должно быть непустым массивом строк" 
            });
        }

        if (!applicants || !Array.isArray(applicants) || applicants.length === 0) {
            return res.status(400).json({ 
                success: false, 
                error: "Поле 'applicants' должно быть непустым массивом строк" 
            });
        }

        // Запускаем перекрестную проверку
        const verificationReport = await validateTrademarks(trademarks, applicants);

        return res.status(200).json({
            success: true,
            timestamp: new Date(),
            summary: {
                totalChecked: verificationReport.length,
                allowedCount: verificationReport.filter(r => r.status === "ALLOWED").length,
                deniedCount: verificationReport.filter(r => r.status === "DENIED").length,
                failedCount: verificationReport.filter(r => r.status === "ERROR").length,
            },
            report: verificationReport
        });

    } catch (error) {
        console.error("Ошибка в контроллере комплаенса:", error.message);
        return res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
  }
};