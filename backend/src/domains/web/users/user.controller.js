const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const { minioClient } = require('../../../platform/storage/minio.client')
const prisma = require('../../../platform/database/prisma');

class UserController {

  // Обновить СВОЙ профиль
  async updateProfile(req, res) {
    try {
      const userId = req.user.id;
      const { firstName, lastName, idInstance, apiTokenInstance, apiUrl, apiMediaUrl } = req.body;

      let finalPhotoUrl = undefined;

      // === ЛОГИКА ОБРАБОТКИ ФОТО ===
      if (req.file) {
        
        // --- ПРОВЕРКА РЕЖИМА РАБОТЫ ---
        if (process.env.STORAGE_PROVIDER === 'minio') {
          // ==========================================
          // ВАРИАНТ А: MINIO
          // ==========================================
          // 1. Оригинал уже загружен нашим Multer! Берем готовый путь для БД.
          finalPhotoUrl = req.file.path; 
          const objectName = req.file.filename; // Например: avatars/170255...-123.jpg
          const bucketName = process.env.MINIO_BUCKET_NAME || 'czh-uploads';
            
          try {
            // 2. Скачиваем оригинал из облака в оперативную память (Buffer)
            const stream = await minioClient.getObject(bucketName, objectName);
            const originalBuffer = await new Promise((resolve, reject) => {
              const chunks = [];
              stream.on('data', chunk => chunks.push(chunk));
              stream.on('end', () => resolve(Buffer.concat(chunks)));
              stream.on('error', reject);
            });

            // 3. Жмем через Sharp прямо в памяти
            const thumbBuffer = await sharp(originalBuffer)
              .resize(300, 300, { fit: 'cover' })
              .webp({ quality: 80 })
              .toBuffer();

            // 4. Формируем имя для миниатюры и грузим обратно
            const parsedPath = path.parse(objectName);
            const thumbObjectName = `${parsedPath.dir ? parsedPath.dir + '/' : ''}${parsedPath.name}_thumb.webp`;

            await minioClient.putObject(bucketName, thumbObjectName, thumbBuffer, thumbBuffer.length, {
              'Content-Type': 'image/webp'
            });
            console.log(`[MinIO] Миниатюра аватара успешно создана: ${thumbObjectName}`);

          } catch (err) {
            console.error("[MinIO] Ошибка генерации миниатюры:", err.message);
          }

        } else {
          // ==========================================
          // ВАРИАНТ Б: ЛОКАЛЬНЫЙ ДИСК (Оставляем вашу логику)
          // ==========================================
          const uploadDir = path.dirname(req.file.path);
          const ext = path.extname(req.file.originalname);
          const baseName = path.parse(req.file.filename).name;

          const originalName = `${baseName}_orig${ext}`;
          const thumbName = `${baseName}_thumb.webp`;

          const originalPath = path.join(uploadDir, originalName);
          const thumbPath = path.join(uploadDir, thumbName);

          // 1. Миниатюра
          await sharp(req.file.path)
            .resize(300, 300, { fit: 'cover' })
            .webp({ quality: 80 })
            .toFile(thumbPath);

          // 2. Оригинал
          fs.renameSync(req.file.path, originalPath);

          // 3. Путь для БД
          finalPhotoUrl = `/uploads/avatars/${originalName}`;
        }
      }

      const dataToUpdate = {
        firstName,
        lastName,
      };

      if (finalPhotoUrl) {
          dataToUpdate.photoUrl = finalPhotoUrl;
      }

      // Если пришли данные Green API, обновляем вложенную модель
      if (idInstance || apiTokenInstance) {
        dataToUpdate.whatsappConfig = {
          upsert: {
            create: { idInstance, apiTokenInstance, apiUrl, apiMediaUrl },
            update: { idInstance, apiTokenInstance, apiUrl, apiMediaUrl }
          }
        };
      }

      const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: dataToUpdate,
        include: { WhatsappConfig: true }
      });

      delete updatedUser.loginCode;
      res.json(updatedUser);

    } catch (e) {
      console.error("Ошибка при обновлении профиля:", e);
      res.status(500).json({ error: 'Ошибка обновления профиля' });
    }
  }

  // ==========================================
  // 2. АДМИНКА (CRUD)
  // ==========================================

  // Получить список (getAll)
  async getAll(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 1000;
      const skip = (page - 1) * limit;

      // Фильтрация (например, поиск по имени/телефону, если передали query param)
      const search = req.query.search || '';
      const where = search ? {
        OR: [
          { firstName: { contains: search, mode: 'insensitive' } },
          { lastName: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
        ]
      } : {};

      const [users, total] = await Promise.all([
        prisma.user.findMany({
          skip,
          take: limit,
          where,
          orderBy: { createdAt: 'desc' },
          
          // ВМЕСТО include ИСПОЛЬЗУЕМ select
          // Это работает как "белый список" — отдаем только то, что перечислили
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            loginCode: true, // Явно НЕ ВКЛЮЧАЕМ
            role: true,
            isActive: true,
            photoUrl: true,
            createdAt: true,
            
            // Связанные таблицы тоже включаем здесь
            WhatsappConfig: true 
            
            // ПОЛЕ loginCode МЫ НЕ УКАЗАЛИ -> ОНО НЕ ВЕРНЕТСЯ
          } 
        }),
        prisma.user.count({ where })
      ]);

      res.json({ 
        users, 
        total, 
        page, 
        pages: Math.ceil(total / limit) 
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }

  // Получить одного (getOne)
  async getOne(req, res) {
    try {
      const { id } = req.params;
      
      if (!id || isNaN(parseInt(id))) {
          return res.status(400).json({ error: 'Некорректный ID' });
      }

      const user = await prisma.user.findUnique({
        where: { id: parseInt(id) },
        include: { WhatsappConfig: true }
      });

      if (!user) {
          return res.status(404).json({ error: 'Пользователь не найден' });
      }

      res.json(user);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }

  // Создать пользователя вручную (create)
  async create(req, res) {
    try {
      const { firstName, lastName, phone, role, isActive, password } = req.body;

      if (!phone) {
        return res.status(400).json({ error: 'Телефон обязателен' });
      }

      // Проверка на дубликат
      const existing = await prisma.user.findUnique({ where: { phone } });
      if (existing) {
        return res.status(409).json({ error: 'Пользователь с таким телефоном уже существует' });
      }

      const newUser = await prisma.user.create({
        data: {
          firstName,
          lastName,
          phone,
          role: role || 'CLIENT', // По дефолту юзер
          isActive: isActive !== undefined ? isActive : true,
          // Если у вас есть поле password (хотя мы на OTP), можно добавить, иначе убрать
        }
      });

      res.status(201).json(newUser);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Ошибка при создании пользователя' });
    }
  }

  // Обновить ЛЮБЫЕ данные пользователя (update)
  async update(req, res) {
    try {
      const { id } = req.params;
      // Извлекаем всё возможное из body
      const { 
        firstName, 
        lastName, 
        phone, 
        role, 
        isActive, 
        whatsappConfig // Ожидаем объект { idInstance, ... } или плоские поля
      } = req.body;

      // Формируем объект обновления
      const dataToUpdate = {
        firstName,
        lastName,
        phone,
        role,
        isActive
      };

      // Чистим undefined поля (чтобы не затереть существующие данные null-ами)
      Object.keys(dataToUpdate).forEach(key => 
        dataToUpdate[key] === undefined && delete dataToUpdate[key]
      );

      // Обработка WhatsappConfig (если передан объект настроек)
      if (whatsappConfig) {
        dataToUpdate.whatsappConfig = {
          upsert: {
            create: { ...whatsappConfig },
            update: { ...whatsappConfig }
          }
        };
      }

      const updatedUser = await prisma.user.update({
        where: { id: parseInt(id) },
        data: dataToUpdate,
        include: { WhatsappConfig: true }
      });

      res.json(updatedUser);
    } catch (e) {
      // Обработка ошибки, если юзера нет
      if (e.code === 'P2025') {
        return res.status(404).json({ error: 'Пользователь не найден' });
      }
      res.status(500).json({ error: e.message });
    }
  }

  // Удалить пользователя (delete)
  async delete(req, res) {
    try {
      const { id } = req.params;

      // Удаляем. 
      // Примечание: Если в схеме Prisma стоит onDelete: Cascade для связей (Tasks, WhatsappConfig), 
      // то всё удалится само. Если нет — упадет ошибка.
      await prisma.user.delete({
        where: { id: parseInt(id) }
      });

      res.json({ success: true, message: 'Пользователь удален' });
    } catch (e) {
      if (e.code === 'P2025') {
        return res.status(404).json({ error: 'Пользователь не найден' });
      }
      res.status(500).json({ error: 'Не удалось удалить пользователя. Возможно, у него есть активные связи.' });
    }
  }

  // Смена статуса (оставил для совместимости, хотя метод update() уже это умеет)
  async updateStatus(req, res) {
    return this.update(req, res); // Просто переиспользуем логику update
  }
}

module.exports = new UserController();