module.exports = ({ config }) => {
  const isAdminBuild = process.env.ADMIN_BUILD === '1';
  return {
    ...config,
    main: isAdminBuild ? 'index.admin.tsx' : 'index.ts',
    name: isAdminBuild ? 'میزان ادمین' : config.name,
    android: {
      ...config.android,
      package: isAdminBuild ? 'com.mezan786.mizanadmin' : config.android?.package,
    },
    plugins: [
      ...(config.plugins || []),
      "ffmpeg-expo"
    ],
  };
};