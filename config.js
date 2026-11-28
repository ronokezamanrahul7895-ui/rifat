/* ============================================================
   config.js — প্রতিটি ক্লায়েন্টের জন্য শুধু এই ফাইলটাই বদলাতে হবে।
   Only this file changes from client to client.
   ============================================================ */
window.APP_CONFIG = {
  // 1) Firebase Console → Project settings → Your apps → Web app → firebaseConfig
  firebase: {
  apiKey: "AIzaSyCdJ6Z6QQRIRVWa5SDXop7Bf9EMvKwU0Y4",
  authDomain: "rifat-1dfbc.firebaseapp.com",
  projectId: "rifat-1dfbc",
  storageBucket: "rifat-1dfbc.firebasestorage.app",
  messagingSenderId: "694207655193",
  appId: "1:694207655193:web:df0590c121f79e0e0f6988",
  measurementId: "G-LN3XPY6Q7T"
};




  // 2) Cloudinary → Settings → Upload → Upload presets (Signing Mode: Unsigned)
  //    শুধু cloudName আর uploadPreset — api_secret কখনো এখানে দেবেন না।
  cloudinary: {
    cloudName: "YOUR_CLOUD_NAME",
    uploadPreset: "YOUR_UNSIGNED_PRESET",
    folder: "coaching"            // ঐচ্ছিক / optional
  },

  // 3) কোচিং সেন্টারের পরিচয় / Branding
  center: {
    name: { bn: "আপনার কোচিং সেন্টার", en: "Your Coaching Center" },
    logo: "",                      // লোগোর ইমেজ URL (ঐচ্ছিক)
    address: "",
    phone: "",
    currency: "৳",
    primaryColor: "#2563eb",
    idPrefix: "S",                 // স্টুডেন্ট আইডি প্রিফিক্স, যেমন S260001
    receiptPrefix: "R"             // রিসিপ্ট নম্বর প্রিফিক্স, যেমন R000001
  },

  // 4) অভিভাবক পেমেন্ট / Guardian online payment
  //    অভিভাবক এই নম্বরে টাকা পাঠিয়ে TrxID দেবেন, আপনি অ্যাপ্রুভ করলে "ভেরিফাইড" দেখাবে।
  //    নম্বর বদলান। যে মাধ্যম দেবেন না, সেই লাইনটা মুছে দিন। সব মুছলে অনলাইন পেমেন্ট বন্ধ থাকবে।
  //    type: "bkash" | "nagad" | "rocket" | "bank" | "other"
  payment: {
    enabled: true,
    methods: [
      { type: "bkash", number: "01XXXXXXXXX", accountType: { bn: "পার্সোনাল", en: "Personal" } },
      { type: "nagad", number: "01XXXXXXXXX", accountType: { bn: "পার্সোনাল", en: "Personal" } }
    ],
    instructions: { bn: "", en: "" }   // ঐচ্ছিক বাড়তি নির্দেশনা / optional extra note
  },

  // 5) শিক্ষার্থী/অভিভাবকের লগইন (ইউজারনেম) এই ডোমেইন দিয়ে ইমেইল হয়ে যায়। সাধারণত বদলানোর দরকার নেই।
  portal: { emailDomain: "portal.example.com" },

  defaultLanguage: "bn",           // "bn" | "en"

  // 6) প্যাকেজ অনুযায়ী মডিউল চালু/বন্ধ (false দিলে মেনুতেই আসবে না)
  features: {
    attendance: true,
    fees: true
  }
};
