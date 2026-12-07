import { useState, useEffect } from 'react';
import {
  TextInput, Button, Paper, Title, Container,
  Group, Text, PinInput, Stack, Center,
  ThemeIcon, Notification, Transition
} from '@mantine/core';

import {
  IconLockSquareRounded, IconArrowLeft, IconPhone, IconX
} from '@tabler/icons-react';

import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../components/AuthContext';
import { usersApi } from './api.users';
import { safeReturnTo } from './return-to';

/* ---------------- BACKGROUND ---------------- */

function AnimatedBackground() {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 0,
        background:
          'radial-gradient(circle at 20% 30%, #d0bfff 0%, transparent 40%), radial-gradient(circle at 80% 70%, #b197fc 0%, transparent 40%), linear-gradient(135deg,#f8f7ff,#ede9fe)',
        animation: 'gradientMove 18s ease infinite'
      }}
    />
  );
}

// 1. Выносим генератор за пределы компонента
const generateParticles = () => {
  return Array.from({ length: 12 }).map(() => {
    // Генерируем случайный размер один раз для каждой частицы
    const size = 4 + Math.random() * 6; 
    
    return {
      top: Math.random() * 100,
      left: Math.random() * 100,
      duration: 10 + Math.random() * 10,
      width: size,
      height: size
    };
  });
};

function Particles() {
  // 2. Инициализируем стейт. Передав функцию без вызова, 
  // мы говорим React: "Выполни это только ОДИН раз при запуске"
  const [particles] = useState(generateParticles);

  return (
    <>
      {particles.map((p, i) => (
        <div
          key={i}
          style={{
            position: "fixed",
            // 3. Берем стабильные значения из нашего стейта
            width: p.width,
            height: p.height,
            filter: "blur(1px)",
            borderRadius: "50%",
            background: "rgba(50, 187, 255, 0.84)",
            opacity: 0.35,
            top: p.top + "%",
            left: p.left + "%",
            animation: `float ${p.duration}s infinite ease-in-out`
          }}
        />
      ))}
    </>
  );
}

/* ---------------- PAGE ---------------- */

export function LoginPage() {

  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [step, setStep] = useState(1);

  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');

  const [loading, setLoading] = useState(false);
  const [timeLeft, setTimeLeft] = useState(300);

  const [userName, setUserName] = useState(null);

  const [toast, setToast] = useState(null);
  const [shake, setShake] = useState(false);

  /* ---------------- TIMER ---------------- */

  useEffect(() => {
    let timer;
    if (step === 2 && timeLeft > 0) {
      timer = setInterval(() => setTimeLeft(prev => prev - 1), 1000);
    } else if (step === 2 && timeLeft === 0) {
      setStep(1);
      setCode('');
      setUserName(null);
      setToast({ message: 'Время действия кода истекло' });
    }

    return () => clearInterval(timer);

  }, [step, timeLeft]);

  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  /* ---------------- SEND PHONE ---------------- */
  const handleSendCode = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const response = await usersApi.sendAuthCode(phone);
      const user = response?.data?.user || response?.user;
      if (user?.firstName) {
        setUserName(user.firstName);
      }
      setTimeLeft(300);
      setStep(2);
    } catch (error) {
      if (error.response?.status === 403) {
        setToast({
          message: 'Вас еще не придумали. Обратитесь к творцу (Администратору) 🧙‍♂️'
        });
      } else {
        setToast({
          message: error.response?.data?.error || 'Ошибка соединения'
        });
      }
      setShake(true);
      setTimeout(() => setShake(false), 400);
    } finally {
      setLoading(false);
    }
  };

  /* ---------------- VERIFY CODE ---------------- */
  const handleVerifyCode = async (e, codeOverride) => {
    if (e) e.preventDefault();
    const finalCode = codeOverride || code;
    if (finalCode.length < 4) return;
    setLoading(true);
    try {
      const data = await usersApi.verifyAuthCode(phone, finalCode);
      const payload = data.success !== undefined ? data : data.data;
      if (payload.success) {
        const { token, user } = payload;
        login(token, user);
        const returnTo = safeReturnTo(searchParams.get('returnTo'));
        if (returnTo) {
          navigate(returnTo);
          return;
        }
        if (!user?.firstName) {
          navigate('/profile');
          return;
        }
        navigate('/dashboard');
      }
    } catch (error) {
      setToast({
        message: error.response?.data?.error || 'Неверный код'
      });
      setCode('');
      setShake(true);
      setTimeout(() => setShake(false), 400);
    } finally {
      setLoading(false);
    }
  };

  const handleCodeChange = (val) => {
    setCode(val);
    if (val.length === 4) {
      handleVerifyCode(null, val);
    }
  };

  useEffect(() => {
    if (step === 2) {
      setTimeout(() => {
        document.querySelector('input')?.focus();
      }, 100);
    }
  }, [step]);

  /* ---------------- UI ---------------- */
  return (
    <>
      <AnimatedBackground />
      <Particles />
      <Transition mounted={!!toast} transition="slide-down" duration={300}>
        {(styles) => (
          <Notification
            style={{
              ...styles,
              position: 'fixed',
              top: 20,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 1000
            }}
            icon={<IconX size={18} />}
            color="red"
            withCloseButton
            onClose={() => setToast(null)}
          >
            {toast?.message}
          </Notification>
        )}
      </Transition>
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          zIndex: 1
        }}
      >
        <Container size={420} w="100%">
          <Paper
            shadow="xl"
            p="xl"
            radius="xl"
            style={{
              backdropFilter: 'blur(16px)',
              background: 'rgba(255,255,255,0.75)',
              border: '1px solid rgba(255,255,255,0.4)',
              boxShadow: '0 20px 60px rgba(0,0,0,0.08)',
              animation: shake ? 'shake .35s' : ''
            }}
          >
            <Center mb="lg">
              <ThemeIcon size={72} radius="xl" color="violet" variant="light">
                <IconLockSquareRounded size={40} stroke={1.5} />
              </ThemeIcon>
            </Center>
            <Title
              ta="center"
              order={2}
              fw={900}
              style={{
                letterSpacing: '-0.5px',
                background: 'linear-gradient(135deg,#5f3dc4,#9775fa)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent'
              }}
            >
              Вход в систему
            </Title>
            <Text c="dimmed" size="sm" ta="center" mt={8} mb={32}>

              {step === 1
                ? 'Введите номер телефона'
                : 'Введите код из сообщения'}

            </Text>
            
            {/* STEP 1 */}
            {step === 1 && (
              <form onSubmit={handleSendCode}>
                <TextInput
                  placeholder="7 (000) 000-00-00"
                  size="lg"
                  variant="filled"
                  leftSection={<IconPhone size={18} />}
                  value={phone}
                  onChange={(e) => {
                    const value = e.currentTarget.value.replace(/\D/g, '');
                    const cleanPhone = (value.length === 11 && value.startsWith('8')) 
                      ? '7' + value.slice(1) 
                      : value;
                    setPhone(cleanPhone);
                  }}
                  required
                />
                <Button
                  type="submit"
                  fullWidth
                  mt="xl"
                  size="lg"
                  radius="md"
                  loading={loading}
                  style={{
                    background: 'linear-gradient(135deg,#7c3aed,#5f3dc4)',
                    boxShadow: '0 10px 25px rgba(36, 81, 245, 0.74)'
                  }}
                >
                  Получить код
                </Button>
              </form>
            )}

            {/* STEP 2 */}
            {step === 2 && (
              <form onSubmit={handleVerifyCode}>
                <Stack align="center" gap="lg">
                  {userName && (
                    <Text fw={600} size="lg" c="violet.7">
                      С возвращением, {userName}! 👋
                    </Text>
                  )}
                  <PinInput
                    length={4}
                    value={code}
                    onChange={handleCodeChange}
                    size="xl"
                    type="number"
                    disabled={loading}
                  />
                  <Group justify="space-between" w="100%">
                    <Button
                      variant="subtle"
                      size="sm"
                      leftSection={<IconArrowLeft size={16} />}
                      onClick={() => {
                        setStep(1);
                        setCode('');
                      }}
                    >
                      Изменить номер
                    </Button>
                    <button type="submit" style={{ display: 'none' }} />
                    <Text size="sm" c={timeLeft < 60 ? 'red.6' : 'dimmed'}>
                      {formatTime(timeLeft)}
                    </Text>
                  </Group>
                </Stack>
              </form>
            )}
          </Paper>
        </Container>
      </div>
    </>
  );
}
