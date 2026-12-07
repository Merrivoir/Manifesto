const express = require('express');
const router = express.Router();
const userController = require('./user.controller');
const authMiddleware = require('../auth/auth.middleware');
const createUploader = require('../../../platform/storage/uploader'); 

// Загрузчик для аватарок (сохраняет в /uploads/avatars)
const avatarUploader = createUploader('avatars');

// ==========================================
// 1. ЛИЧНЫЙ КАБИНЕТ (Self)
// ==========================================

// Обновление своего профиля (Данные + Аватар)
// PUT /api/users/profile
// ВАЖНО: Этот роут должен быть ВЫШЕ, чем /:id
router.put('/profile', 
    authMiddleware, 
    avatarUploader.single('avatar'), 
    userController.updateProfile
);


// ==========================================
// 2. УПРАВЛЕНИЕ ПОЛЬЗОВАТЕЛЯМИ (Admin / CRUD)
// ==========================================

// Получить всех (getAll)
// GET /api/users
router.get('/', authMiddleware, userController.getAll);

// Создать нового (create)
// POST /api/users
router.post('/', authMiddleware, userController.create);

// Получить одного по ID (getOne)
// GET /api/users/:id
router.get('/:id', authMiddleware, userController.getOne);

// Обновить данные пользователя (update)
// PATCH /api/users/:id
router.patch('/:id', authMiddleware, userController.update);

// Удалить пользователя (delete)
// DELETE /api/users/:id
router.delete('/:id', authMiddleware, userController.delete);


module.exports = router;