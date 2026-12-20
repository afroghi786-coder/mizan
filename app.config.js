module.exports = ({ config }) => {
  const isAdminBuild = process.env.ADMIN_BUILD === '1';
  
  // ایمن‌سازی config.android برای جلوگیری از کرش بی‌صدا
  const safeAndroid = config.android || {};

  return {
    ...config,
    main: isAdminBuild ? 'index.admin.tsx' : 'index.ts',
    name: isAdminBuild ? 'میزان ادمین' : config.name,
    android: {
      ...safeAndroid, // ✅ حالا کاملاً ایمن است
      package: isAdminBuild ? 'com.mezan786.mizanadmin' : (safeAndroid.package || 'com.mizan.default'),
    },
    // ⚠️ پلاگین ffmpeg-expo همچنان غیرفعال است تا بیلد وب کرش نکند
    // plugins: [
    //   ...(config.plugins || []),
    //   "ffmpeg-expo"
    // ],
  };
};