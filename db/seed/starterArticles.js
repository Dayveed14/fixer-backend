/* ===========================
   STARTER ARTICLES
   Ten practical guides so the blog isn't empty before the weekly AI
   articles build up. Same shape as the AI's articles (rendered by
   contentAutomation.articleHtml). Loaded by scripts/seed-articles.js;
   edit freely in Admin → Articles afterwards.
=========================== */

module.exports = [
  {
    title: "Protect Your Laptop From Power Surges",
    category: "Hardware",
    tags: ["power", "surge", "charger", "laptop"],
    excerpt: "Simple habits that stop surges, when power comes back, from killing your charger or motherboard.",
    image_query: "laptop charger socket",
    intro:
      "Power in Nigeria can go from steady to spiky in seconds. The moment light is restored, or when a generator is switched over, the voltage can jump well above normal. Laptop chargers absorb most of it, but repeated spikes wear them out, and a big one can damage the laptop itself. A few cheap habits protect you.",
    sections: [
      {
        heading: "Use a real surge protector, not just an extension box",
        paragraphs: [
          "Many extension boxes have no surge protection at all. A proper surge protector says so on the label and usually has a rating in joules and an indicator light that shows the protection is still working.",
        ],
        bullets: [
          "Look for a joule rating on the label; higher is better",
          "Replace it if the protection light goes off: it has done its job and is now just an extension",
          "Don't plug one extension box into another",
        ],
      },
      {
        heading: "Unplug during outages and storms",
        paragraphs: [
          "When the power goes, unplug the charger from the wall. Plug it back in a few minutes after power returns, once it has settled. In thunderstorms, unplug completely: no surge protector stops a direct lightning strike.",
        ],
        bullets: [],
      },
      {
        heading: "Consider a stabiliser or UPS for a desk setup",
        paragraphs: [
          "If you work from a desk every day, a voltage stabiliser smooths out high and low voltage, and a UPS adds a battery so a sudden outage doesn't switch off a desktop computer mid-work. Buy from a reputable shop and check the rating covers what you plug in.",
        ],
        bullets: [],
      },
      {
        heading: "Watch for warning signs",
        paragraphs: ["A damaged charger is a fire risk. Stop using it at once if you notice any of these:"],
        bullets: ["A burning smell", "Buzzing, clicking or crackling", "The brick gets very hot", "The laptop only works on battery, or charges on and off"],
      },
    ],
    when_to_get_help:
      "If your laptop won't power on after a surge, don't keep trying different chargers: a wrong charger can make things worse. A Fixer technician can test the charger and the laptop's charging circuit safely.",
  },
  {
    title: "Why Is My Laptop So Hot? Keeping It Cool in Heat and Dust",
    category: "Maintenance",
    tags: ["overheating", "fan", "dust", "laptop"],
    excerpt: "Heat and dust make laptops slow and noisy. Here's how to keep yours cool, and when a clean-out is due.",
    image_query: "laptop desk work",
    intro:
      "Laptops get rid of heat through small vents and a fan. In a hot room, on a bed, or after months of dust, that air can't flow, so the laptop slows itself down to avoid damage. If yours is hot, loud or suddenly slow, heat is a likely cause.",
    sections: [
      {
        heading: "Give it room to breathe",
        paragraphs: [
          "Most laptops pull air in from underneath. A bed, pillow or your lap blocks those vents. Use a hard, flat surface, or a cheap laptop stand that lifts the back.",
        ],
        bullets: ["Keep the vents clear on all sides", "Avoid direct sun and hot car dashboards", "A stand or cooling pad helps for long work sessions"],
      },
      {
        heading: "Clean the vents safely",
        paragraphs: [
          "Shut the laptop down and unplug it. Use short bursts of compressed air through the vents, holding the can upright. If you can see the fan through the grille, keep it from spinning too fast with a toothpick while you blow. Don't use a vacuum cleaner on the inside: it can create static.",
        ],
        bullets: [],
      },
      {
        heading: "Check what's making it work hard",
        paragraphs: [
          "On Windows, press Ctrl + Shift + Esc to open Task Manager and sort by CPU. A browser with many tabs, a stuck update or unwanted software can keep the processor busy and the fan roaring.",
        ],
        bullets: [],
      },
      {
        heading: "Signs it needs more than a quick clean",
        paragraphs: ["Some problems need the laptop opened up, which is best left to a technician:"],
        bullets: ["It shuts down by itself when busy", "The fan grinds, rattles or never stops", "It's hot even when doing nothing", "It's been over two years since it was cleaned inside"],
      },
    ],
    when_to_get_help:
      "Opening a laptop to clean the fan or replace thermal paste needs the right tools and care. If yours still overheats after the steps above, book a Fixer technician for an internal clean.",
  },
  {
    title: "Make Your Laptop Battery Last Longer",
    category: "Hardware",
    tags: ["battery", "charging", "laptop"],
    excerpt: "Daily habits and settings that keep your battery healthy for longer, plus the signs it needs replacing.",
    image_query: "laptop battery charging",
    intro:
      "Laptop batteries wear out over time. That's normal, but heat and some charging habits speed it up. With a few changes you can get more hours per charge today and more years from the battery overall.",
    sections: [
      {
        heading: "Keep it cool",
        paragraphs: [
          "Heat is the biggest enemy of lithium batteries. Don't leave a laptop charging on a bed or in a hot car, and avoid heavy gaming or video editing on a hot surface.",
        ],
        bullets: [],
      },
      {
        heading: "Use your laptop's battery care setting",
        paragraphs: [
          "Many laptops can stop charging at around 80% when they're plugged in most of the time. Look in your manufacturer's app (for example Lenovo Vantage, Dell Power Manager, HP or ASUS battery settings) or in the BIOS. On a Mac, Optimised Battery Charging does a similar job.",
        ],
        bullets: [],
      },
      {
        heading: "Get more hours from each charge",
        paragraphs: [],
        bullets: [
          "Lower the screen brightness: the screen uses a lot of power",
          "Turn on battery saver (Windows) or Low Power Mode (Mac)",
          "Close apps you're not using, especially browsers with many tabs",
          "Turn off keyboard backlight and Bluetooth when you don't need them",
        ],
      },
      {
        heading: "Signs the battery needs replacing",
        paragraphs: [
          "On Windows you can create a battery report: open Command Prompt and type powercfg /batteryreport. It compares the battery's design capacity with what it holds now.",
        ],
        bullets: ["It dies within minutes of unplugging", "The percentage jumps around", "The laptop only works when plugged in", "The case or touchpad is bulging"],
      },
    ],
    when_to_get_help:
      "A swollen battery is dangerous: stop using and charging the laptop, and don't press on it or try to remove it yourself. Bring it to a Fixer technician to replace it safely with the right part.",
  },
  {
    title: "Slow Windows Laptop? Fixes to Try Before You Upgrade",
    category: "Software",
    tags: ["windows", "slow", "performance", "startup"],
    excerpt: "Free checks that often make a slow Windows laptop feel new again, and when an SSD or RAM upgrade is worth it.",
    image_query: "computer screen work",
    intro:
      "A slow laptop doesn't always need replacing. Too many startup apps, a nearly full drive, pending updates or unwanted software are common causes, and they cost nothing to fix.",
    sections: [
      {
        heading: "Stop apps starting with Windows",
        paragraphs: [
          "Open Task Manager (Ctrl + Shift + Esc), go to Startup apps, and disable anything you don't need the moment you switch on. Your antivirus and touchpad or sound drivers should stay on.",
        ],
        bullets: [],
      },
      {
        heading: "Free up disk space",
        paragraphs: [
          "Windows slows down when the system drive is nearly full. Go to Settings → System → Storage and use the cleanup recommendations. Empty the Recycle Bin and move large videos to an external drive or cloud storage.",
        ],
        bullets: [],
      },
      {
        heading: "Update, restart, and scan",
        paragraphs: [],
        bullets: [
          "Install pending Windows updates, then restart properly",
          "Run a full scan with Windows Security",
          "Uninstall programs you don't recognise or no longer use",
          "Restart at least once a week; sleep alone doesn't clear everything",
        ],
      },
      {
        heading: "When an upgrade makes sense",
        paragraphs: [
          "If your laptop still uses a spinning hard drive (HDD), replacing it with an SSD is usually the biggest speed boost you can buy. Adding RAM helps if Task Manager shows memory near 100% during normal work. Not every laptop can be upgraded, so check before buying parts.",
        ],
        bullets: [],
      },
    ],
    when_to_get_help:
      "If it's still slow after these steps, or you want an SSD or RAM upgrade with your files moved across, a Fixer technician can check what your laptop supports and do it for you.",
  },
  {
    title: "Spot a Phishing Message Before It Costs You",
    category: "Security",
    tags: ["scam", "phishing", "otp", "whatsapp", "security"],
    excerpt: "Urgency, strange links and requests for your OTP: the signs a 'bank' or 'delivery' message is a scam.",
    image_query: "smartphone message security",
    intro:
      "Phishing messages pretend to be from your bank, a delivery company, a mobile network or even a friend on WhatsApp. Their goal is to rush you into clicking a link, sharing a code or sending money. Knowing the signs protects your accounts.",
    sections: [
      {
        heading: "The warning signs",
        paragraphs: [],
        bullets: [
          "Pressure to act now: 'your account will be blocked today'",
          "A link to a website that isn't the real company's address",
          "A request for your PIN, password, BVN or one-time code (OTP)",
          "A prize or refund you didn't expect",
          "A friend's account suddenly asking for money or a code",
        ],
      },
      {
        heading: "Never share your OTP",
        paragraphs: [
          "A one-time password is the key to your account. Your bank, your mobile network and genuine support staff will never ask you for it. Anyone who asks is trying to get into your account.",
        ],
        bullets: [],
      },
      {
        heading: "Check before you act",
        paragraphs: [
          "Close the message and contact the company yourself, using the number on your card or on their official website. If a friend asks for money, call them on a number you already have.",
        ],
        bullets: [],
      },
      {
        heading: "Protect your accounts in advance",
        paragraphs: [],
        bullets: [
          "Turn on two-step verification in WhatsApp (Settings → Account)",
          "Use different passwords for email, banking and social media",
          "Keep your phone and apps updated",
        ],
      },
    ],
    when_to_get_help:
      "If you clicked a link or shared a code, call your bank immediately using its official number and change your passwords. If you think your phone or laptop has been infected, Fixer can check and clean it.",
  },
  {
    title: "Back Up Your Files the Simple Way",
    category: "Maintenance",
    tags: ["backup", "cloud", "files", "data"],
    excerpt: "A simple backup routine so a stolen, dropped or dead laptop doesn't take your photos and work with it.",
    image_query: "external hard drive computer",
    intro:
      "Laptops get stolen, phones get dropped and drives fail without warning. A backup is the only thing that turns a disaster into an inconvenience. It doesn't have to be complicated.",
    sections: [
      {
        heading: "The 3-2-1 idea",
        paragraphs: ["A good rule of thumb: keep three copies of important files, on two different types of storage, with one copy somewhere else."],
        bullets: ["Copy 1: on your laptop or phone", "Copy 2: on an external drive or flash drive", "Copy 3: in the cloud (Google Drive, OneDrive or iCloud)"],
      },
      {
        heading: "Turn on automatic cloud backup",
        paragraphs: [
          "On Windows, OneDrive can back up your Desktop, Documents and Pictures folders automatically. On Android, Google One and Google Photos back up photos and settings; on iPhone, use iCloud. Automatic beats manual because you'll forget.",
        ],
        bullets: [],
      },
      {
        heading: "Use an external drive for big files",
        paragraphs: [
          "Videos and large projects fill free cloud storage quickly. Copy them to an external drive once a month, then unplug the drive and keep it somewhere safe, so a virus or surge can't reach it.",
        ],
        bullets: [],
      },
      {
        heading: "Test that it works",
        paragraphs: ["Every few months, open a few files from your backup. A backup you've never checked might not be there when you need it."],
        bullets: [],
      },
    ],
    when_to_get_help:
      "If a drive has failed or files have disappeared, stop using the device straight away: writing new files can make recovery harder. Fixer can assess whether your data can be recovered.",
  },
  {
    title: "Better Wi-Fi at Home Without Buying a New Router",
    category: "Networking",
    tags: ["wifi", "router", "internet", "data"],
    excerpt: "Placement, restarts and settings that fix most slow or patchy home Wi-Fi, plus ways to save data.",
    image_query: "wifi router home",
    intro:
      "Slow Wi-Fi isn't always your internet provider's fault. Where the router sits, what's around it and how many devices are connected all make a big difference.",
    sections: [
      {
        heading: "Move the router",
        paragraphs: [
          "Wi-Fi spreads out from the router, and thick walls, metal and water get in the way. Put the router high up, near the middle of the home, and away from microwaves, fridges and metal cabinets.",
        ],
        bullets: [],
      },
      {
        heading: "Restart it properly",
        paragraphs: [
          "Switch the router off, wait about 30 seconds, then switch it back on. This clears many slowdowns. Some routers also have an option to restart automatically once a week.",
        ],
        bullets: [],
      },
      {
        heading: "Check the basics in the settings",
        paragraphs: [],
        bullets: [
          "Use a strong Wi-Fi password so neighbours aren't sharing your connection",
          "Change the router's admin password from the default",
          "If you have a 5 GHz network, use it near the router: it's faster at short range",
          "Use 2.4 GHz further away: it reaches further but is slower",
        ],
      },
      {
        heading: "Save data on capped plans",
        paragraphs: [],
        bullets: [
          "Set Windows to treat your Wi-Fi as a metered connection to limit background downloads",
          "Turn off auto-play for videos in social apps",
          "Lower video quality in YouTube and streaming apps",
          "Schedule big updates for when you have data to spare",
        ],
      },
    ],
    when_to_get_help:
      "If only one laptop has trouble connecting while other devices are fine, the problem may be its Wi-Fi card or drivers. A Fixer technician can diagnose it in a remote session.",
  },
  {
    title: "Buying a Used Laptop or Phone? Check These Before You Pay",
    category: "Hardware",
    tags: ["buying", "used", "laptop", "phone", "checklist"],
    excerpt: "A practical checklist for fairly used laptops and phones, so you don't pay for hidden faults.",
    image_query: "used laptop phone",
    intro:
      "Fairly used devices can be great value, but hidden faults are common. Take your time, test properly and never pay before checking. Meet in a safe public place if you're buying from a stranger.",
    sections: [
      {
        heading: "For laptops",
        paragraphs: [],
        bullets: [
          "Check the battery holds charge for at least 20–30 minutes unplugged",
          "Test every key, the touchpad, all USB ports and the charging port",
          "Look for dead pixels or lines on the screen with a plain white page",
          "Connect to Wi-Fi and play a video with sound",
          "Check the specs in Settings → System → About match what you were told",
        ],
      },
      {
        heading: "For phones",
        paragraphs: [],
        bullets: [
          "Make sure it's not locked to someone else's Google or Apple account",
          "Check the IMEI by dialling *#06# and compare it with the box",
          "Test calls, the speaker, both cameras and the charging port",
          "Look at battery health (in Settings on iPhone)",
          "Check for a lifted screen or swollen back, which can mean a bad battery",
        ],
      },
      {
        heading: "Red flags",
        paragraphs: ["Walk away if the seller won't let you test the device, the price is far below the usual market price, or the phone is still signed in to an account they can't remove."],
        bullets: [],
      },
    ],
    when_to_get_help:
      "Not sure about a device? Book a Fixer video call before you pay and a technician can walk you through the checks, or bring it in for an inspection.",
  },
  {
    title: "Phone Storage Full? Free Up Space Without Losing Photos",
    category: "Software",
    tags: ["phone", "storage", "whatsapp", "android", "iphone"],
    excerpt: "Where your phone's storage really goes, and how to clear it safely, starting with WhatsApp.",
    image_query: "smartphone photos",
    intro:
      "When storage fills up, phones slow down, apps crash and updates fail. The good news is that most of the space is usually taken by a few things you can clear safely.",
    sections: [
      {
        heading: "See what's using space",
        paragraphs: ["On Android, go to Settings → Storage. On iPhone, go to Settings → General → iPhone Storage. Both show which apps and file types take the most room."],
        bullets: [],
      },
      {
        heading: "Clear WhatsApp media",
        paragraphs: [
          "WhatsApp is often the biggest culprit: every video and voice note in every group is saved. In WhatsApp, go to Settings → Storage and data → Manage storage to review and delete large files. Turn off media auto-download for mobile data in the same menu.",
        ],
        bullets: [],
      },
      {
        heading: "Back up photos, then free space",
        paragraphs: [
          "Turn on backup in Google Photos or iCloud Photos first and let it finish. Then use the 'free up space' option, which removes copies that are safely backed up. Check a few photos online before deleting anything.",
        ],
        bullets: [],
      },
      {
        heading: "Quick wins",
        paragraphs: [],
        bullets: [
          "Uninstall apps you haven't opened in months",
          "Clear the cache of big apps like browsers and TikTok",
          "Empty the Downloads folder",
          "Delete old screenshots and duplicate photos",
        ],
      },
    ],
    when_to_get_help:
      "If your phone says storage is full but you can't find what's using it, or it stays slow after clearing space, Fixer can help in a quick video or remote session.",
  },
  {
    title: "Spilled Liquid on Your Laptop? What to Do in the First Minutes",
    category: "Hardware",
    tags: ["liquid", "water", "spill", "laptop", "damage"],
    excerpt: "Quick, safe steps after a spill that give your laptop the best chance, and the common mistakes to avoid.",
    image_query: "coffee laptop desk",
    intro:
      "Water, tea or a drink on a laptop is one of the most common accidents. What you do in the first few minutes matters most. Act fast, but don't panic.",
    sections: [
      {
        heading: "Do this straight away",
        paragraphs: [],
        bullets: [
          "Unplug the charger, keeping your hands dry",
          "Hold the power button to switch it off; don't wait to save your work",
          "Unplug anything connected to it",
          "Wipe off the liquid you can see with a dry cloth",
          "Open it wide and turn it upside down in a tent shape so liquid can drain out",
        ],
      },
      {
        heading: "Don't do these",
        paragraphs: [],
        bullets: [
          "Don't switch it on to 'check if it still works'",
          "Don't use a hair dryer: heat can push liquid further in and damage parts",
          "Don't put it in rice: it doesn't dry the inside and leaves dust behind",
          "Don't shake it",
        ],
      },
      {
        heading: "Why sugary drinks are worse",
        paragraphs: [
          "Water can sometimes dry out with no lasting damage, but tea with sugar, soft drinks and juice leave sticky residue that keeps corroding the circuits for days, even after the laptop seems dry. These need a proper internal clean soon.",
        ],
        bullets: [],
      },
    ],
    when_to_get_help:
      "Liquid damage is a job for a technician: the laptop needs opening, the battery disconnecting and the board cleaning. The sooner it's seen, the better the chances. Book a Fixer repair or send the laptop in for collection.",
  },
];
