# Steed — Smart Driving Assistant

مشروع مساعد قيادة ذكي يتكوّن من تطبيق جوّال باستخدام Expo وReact Native، وواجهة خلفية باستخدام Fastify وTypeScript، مع PostgreSQL وPostGIS لتخزين بيانات التطبيق والمواقع.

## مكوّنات المشروع

- `backend/` — REST API، المصادقة، الرحلات، الكاميرات، البلاغات، وتحليلات القيادة.
- `mobile/` — تطبيق Expo للهواتف والويب.

## المتطلبات

- Node.js 20 أو أحدث وnpm.
- PostgreSQL 15 أو أحدث مع إضافة PostGIS.
- Mapbox access token لتشغيل الخرائط على البناء الأصلي للتطبيق.

## تشغيل الخادم الخلفي

أنشئ قاعدة بيانات باسم `sda_db`، ثم فعّل PostGIS عليها:

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
```

من مجلد المشروع:

```powershell
cd backend
npm install
Copy-Item .env.example .env
```

عدّل `backend/.env` وأدخل بيانات اتصال قاعدة البيانات ومفتاح JWT الخاص بك:

```env
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/sda_db?schema=public"
JWT_SECRET=replace-with-a-long-random-secret
PORT=3000
HOST=0.0.0.0
```

لا ترفع ملف `.env` إلى GitHub ولا تستخدم القيم التجريبية في بيئة إنتاجية.

أنشئ Prisma Client وطبّق migrations ثم شغّل الخادم:

```powershell
npm run db:generate
npm run db:migrate
npm run dev
```

لفحص اتصال الخادم:

```text
http://localhost:3000/api/health
```

## تشغيل تطبيق الهاتف

افتح نافذة Terminal جديدة من جذر المشروع:

```powershell
cd mobile
npm install
$env:EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN="pk.your-mapbox-token"
npx expo start
```

استخدم خيارات Expo لتشغيل التطبيق على Android أو iOS أو الويب. لتشغيله على هاتف فعلي، تأكد أن الهاتف والكمبيوتر على الشبكة نفسها وأن جدار الحماية يسمح بالاتصال بمنفذ `3000`.

## أوامر مفيدة

من `backend/`:

```powershell
npm run build
npm run db:studio
```

من `mobile/`:

```powershell
npm run lint
```

## ملاحظات

- عنوان API في تطبيق الهاتف يُحدد تلقائيًا حسب منصة التشغيل وعنوان مضيف Expo؛ الخادم الخلفي يجب أن يعمل على المنفذ `3000`.
- احتفظ بمفاتيح API وكلمات المرور خارج المستودع. استخدم ملفات `.env` محلية، ولا تضفها إلى Git.
