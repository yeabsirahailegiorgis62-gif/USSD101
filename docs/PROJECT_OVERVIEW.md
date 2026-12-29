# Project Overview: CBE USSD Banking Simulator (DEMO)

## 1. Purpose & Executive Summary

The **CBE USSD Banking Simulator** is an Android-style mobile application prototype designed for a technical demonstration to the **Commercial Bank of Ethiopia (CBE)**. It reproduces the end-to-end user experience of CBE Mobile Banking via USSD (`*889#`) inside a controlled, strictly isolated simulation environment.

> **Mandatory Demo Isolation Notice:**  
> This application is a **DEMO simulator**. It does **not** connect to live CBE banking APIs, does **not** process real financial transactions, and must **never** request or store real customer banking PINs or credentials. All customer profiles, account numbers, balances, references, and SMS notifications are fictional.

---

## 2. Core User Journey

Based on the supplied CBE reference screen recording, the simulator reproduces the following interactive flow:

1. **Application Activation & Setup (Demo Gate):** Users activate the demo environment using a server-verified activation code and configure a fictional 4-digit demo PIN.
2. **Android-Style Phone Dialer:** Users unlock the dialer (`Phone` and `Messages` tabs), view the simulated black Android status bar with mobile-data (`4G`) and battery indicators, dial `*889#`, and tap the green circular call button.
3. **USSD Session Initiation:** A dark bottom toast with a 4-dot rotating indicator (`"USSD code running..."`) displays for the configured 3–5 second loading window, followed by the rounded dark-gray USSD dialog (`Cancel` | `Send`). Invalid codes return `"Connection problem or invalid MMI code."`.
4. **Direct PIN Authentication:** `*889#` opens directly to:
   `Welcome to CBE Mobile Banking.\nPlease enter your PIN to login:`
5. **Numbered Banking Menus (`Key:Label`):** Upon authentication, the exact observed main menu is presented:
   - `1:My Account`
   - `2:Transfer to CBE Account`
   - `3:Beneficiary`
   - `4:Own Account Transfer`
   - `5:CBE Fast Loan`
   - `6:ATM Cash Out`
   - `7:Airtime`
   - `8:Other Transfers`
   - `9:CBEBirr`
   - `10:Next`
6. **Sequential Transaction Prompts & Recipient Verification:** Selecting `2:Transfer to CBE Account` guides the user through source account selection (`Transfer from CBE Account`), Phone or account target input, **mandatory manual recipient full-name entry & exact verification**, recipient confirmation, `Enter Amount`, `Enter Reason`, and transfer summary + `Enter PIN to pay`.
7. **Completion & Simulated SMS Notification:** Upon completion, the USSD dialog displays the exact CBE completion summary with `1:Back`, triggers an in-app `CBE DEMO` notification banner at the top of the screen, and persists the full message and receipt inside the dark-themed `Messages` conversation thread (`View all >` scrollable reader + `Copy text`).

---

## 3. Repository Inspection Summary

At project initialization (`/home/yeabsira-hailegiorgis/Documents/USSD`), the workspace was an empty directory without an existing Git repository, `package.json`, or source files. Phase 1 established:

- Git repository (`main` branch) and `.gitignore`.
- **Frontend + Mobile Shell (root):** React 18, TypeScript (strict mode), Vite, Tailwind CSS, and Capacitor configuration (`capacitor.config.ts`) for Android packaging.
- **Backend (`server/`):** NestJS 10, TypeScript (strict mode), Prisma ORM, and PostgreSQL configuration (`docker-compose.yml`).
- **Modular Directory Structure:** Clean separation across `src/features/*` and `server/src/modules/*`.
- **Private Administration Control Plane (`/admin`):** Isolated React administration dashboard backed by `/api/admin/*` routes, strict `ACTIVATION_ADMIN` JWT RBAC, CLI bootstrap provisioning, customer suspension, activation code lifecycle management, audited balance adjustments, immutable transaction/receipt inspection, and immutable audit logs.

