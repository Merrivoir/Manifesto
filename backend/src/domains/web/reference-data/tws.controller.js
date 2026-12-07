// backend/src/modules/database/tws.controller.js
const belarusService = require('./tws.service');

class TWSController {

  // POST /api/tnved/belarus/sync
  syncBelarus = async (req, res) => {
    try {
      const { codes, debug } = req.body;

      if (debug && codes && codes.length === 1) {
        // Режим отладки в реальном времени для одного кода
        const htmlDump = await belarusService.getRawHtmlForDebug(codes[0]);
        return res.send(htmlDump); // Отправляем чистый HTML в браузер/Postman
      }

      // Обычный запуск в фоне
      belarusService.syncWithDiagnostics(codes).catch(e => console.error(e));

      res.json({ success: true, message: 'Синхронизация запущена.' });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }

  // GET /api/tnved/belarus/:code
  getBelarusCodes = async (req, res) => {
    try {
      const { code } = req.params;

      // Базовая форматная проверка (10 цифр)
      if (!code || !/^\d{10}$/.test(code)) {
        return res.status(400).json({ error: "Код ТНВЭД должен состоять из 10 цифр" });
      }

      // 🔥 ИСПОЛЬЗУЕМ ORM PRISMA
      // Используем findFirst на случай, если code не помечен как @unique в схеме,
      // и select, чтобы не тянуть лишние поля (например, updatedAt)
      const rawItem = await prisma.TnvedRaw.findFirst({
        where: { code: code },
        select: { fullDescription: true }
      });

      if (!rawItem) {
        return res.status(404).json({ 
          error: `Код ${code} не найден в основной базе ТНВЭД.` 
        });
      }

      console.log(`✅ Код ${code} валиден. Описание загружено. Запускаю парсинг...`);
      
      const results = await belarusService.previewCodes(code);

      res.json({
        success: true,
        fullDescription: rawItem.fullDescription,
        count: results.length,
        data: results.additionalCodes,
        noTariff: results.nonTariffMeasures
      });

    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }
}

module.exports = new TWSController();