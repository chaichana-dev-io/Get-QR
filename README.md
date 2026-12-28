# ShortQR Studio

เว็บย่อลิงก์และสร้าง QR Code: หน้าเว็บอยู่บน GitHub Pages ข้อมูลอยู่บน Supabase ไม่มีขั้นตอน build

## ติดตั้ง

1. **Supabase**: สร้างโปรเจกต์ใหม่ เปิด SQL Editor วางไฟล์ `supabase/schema.sql` ทั้งหมด แล้วกด Run
2. **สร้างผู้ใช้**: Authentication > Users > Add user ใส่อีเมลและรหัสผ่านของคุณ แล้วปิดการสมัครสมาชิกเองในการตั้งค่า Authentication (ถ้าใช้คนเดียว)
3. **เชื่อมต่อ**: ใส่ Project URL และ publishable (หรือ anon) key ใน `config.js`
4. **GitHub**: สร้าง repository อัปโหลดไฟล์ทั้งหมด แล้วไปที่ Settings > Pages เลือก Deploy from a branch, `main`, `/ (root)`

publishable/anon key ใส่ในโค้ดสาธารณะได้ เพราะสิทธิ์ถูกคุมด้วย Row Level Security ใน `schema.sql`
**ห้าม** ใส่ secret หรือ service_role key

## ไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `config.js` | ชื่อเว็บและค่าเชื่อมต่อ |
| `redirect.js` | เปิดลิงก์สั้น `?c=รหัส` แล้วส่งต่อ |
| `store.js` | อ่าน/เขียนข้อมูล (Supabase หรือโหมดทดลอง) |
| `qr.js` | สร้าง QR Code |
| `app.js`, `style.css` | หน้าจอทั้งหมด |
| `supabase/schema.sql` | ตาราง สิทธิ์ และฟังก์ชันฐานข้อมูล |

รหัสผ่าน Wi-Fi ใน QR Code ที่กดบันทึก จะถูกเก็บในฐานข้อมูลแบบอ่านได้โดยเจ้าของบัญชี
