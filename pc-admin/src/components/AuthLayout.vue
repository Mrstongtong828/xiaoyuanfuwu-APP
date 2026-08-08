<script setup>
import { RouterView } from 'vue-router'
import { DataAnalysis, Goods, Printer, Van } from '@element-plus/icons-vue'

const features = [
  {
    icon: Goods,
    title: '二手交易，安全便捷',
    description: '闲置物品快速流转，校内交易更放心',
    tone: 'blue',
  },
  {
    icon: Van,
    title: '跑腿取件，省时省心',
    description: '代取快递、代买代办，互助更高效',
    tone: 'green',
  },
  {
    icon: Printer,
    title: '打印服务，随时可用',
    description: '在线提交、快速打印，自助取件',
    tone: 'orange',
  },
  {
    icon: DataAnalysis,
    title: '数据管理，一目了然',
    description: '订单数据实时统计，管理更轻松',
    tone: 'violet',
  },
]
</script>

<template>
  <div class="auth-scene">
    <main class="auth-shell">
      <section class="auth-brand" aria-label="校园生活服务简介">
        <img
          class="brand-background"
          src="/assets/login-campus-night.jpg"
          alt="夜色中的校园湖畔"
        />
        <div class="brand-tint" aria-hidden="true"></div>

        <div class="brand-content">
          <header class="brand-lockup">
            <img class="brand-avatar" src="/assets/login-avatar.jpg" alt="校园生活服务" />
            <div>
              <strong>校园生活服务</strong>
              <span>管理后台</span>
            </div>
          </header>

          <div class="brand-copy">
            <h1>连接校园<span>生活</span><br />让服务触手可及</h1>
            <i aria-hidden="true"></i>
            <p>让二手交易、跑腿取件、打印服务更便捷高效</p>
          </div>

          <div class="feature-list">
            <article
              v-for="(feature, index) in features"
              :key="feature.title"
              class="feature-item"
              :style="{ '--feature-delay': `${180 + index * 90}ms` }"
            >
              <span class="feature-icon" :class="`is-${feature.tone}`">
                <el-icon><component :is="feature.icon" /></el-icon>
              </span>
              <span class="feature-copy">
                <strong>{{ feature.title }}</strong>
                <small>{{ feature.description }}</small>
              </span>
            </article>
          </div>
        </div>
      </section>

      <section class="auth-form-area">
        <RouterView />
      </section>

      <footer class="auth-footer">
        <span>© 2026 校园生活服务管理后台 版权所有</span>
        <span>建议使用 Chrome / Edge / Firefox 等现代浏览器访问</span>
      </footer>
    </main>
  </div>
</template>

<style lang="scss" scoped>
.auth-scene {
  box-sizing: border-box;
  min-height: 100vh;
  padding: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #eaf0f8 url('/assets/login-campus-night.jpg') center / cover fixed;
  overflow: hidden;
}

.auth-shell {
  width: min(1480px, 100%);
  height: calc(100vh - 16px);
  min-height: 720px;
  display: grid;
  grid-template-columns: minmax(520px, 1.02fr) minmax(520px, 0.98fr);
  grid-template-rows: minmax(0, 1fr) 84px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.74);
  border-radius: 8px;
  background: rgba(248, 251, 255, 0.76);
  box-shadow: 0 24px 70px rgba(14, 47, 94, 0.2);
  backdrop-filter: blur(22px) saturate(125%);
}

.auth-brand {
  position: relative;
  min-width: 0;
  overflow: hidden;
  color: #fff;
}

.brand-background,
.brand-tint {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.brand-background {
  object-fit: cover;
  object-position: center;
  animation: background-breathe 16s ease-in-out infinite alternate;
}

.brand-tint {
  background: rgba(8, 61, 138, 0.34);
}

.brand-content {
  position: relative;
  z-index: 1;
  height: 100%;
  padding: clamp(46px, 5.5vh, 68px) clamp(38px, 3.2vw, 54px);
  display: flex;
  flex-direction: column;
}

.brand-lockup {
  display: flex;
  align-items: center;
  gap: 15px;
  animation: enter-left 700ms cubic-bezier(0, 0, 0.15, 1) both;

  div {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  strong {
    font-size: 18px;
    line-height: 1.2;
    font-weight: 700;
  }

  span {
    font-size: 13px;
    color: rgba(255, 255, 255, 0.76);
  }
}

.brand-avatar {
  width: 58px;
  height: 58px;
  object-fit: cover;
  border: 2px solid rgba(255, 255, 255, 0.82);
  border-radius: 8px;
  box-shadow: 0 10px 25px rgba(2, 27, 67, 0.24);
}

.brand-copy {
  margin-top: clamp(54px, 8.4vh, 98px);
  animation: enter-left 760ms 80ms cubic-bezier(0, 0, 0.15, 1) both;

  h1 {
    margin: 0;
    font-size: clamp(36px, 3.4vw, 48px);
    line-height: 1.24;
    font-weight: 750;
    letter-spacing: 0;
    text-shadow: 0 6px 22px rgba(0, 33, 82, 0.22);
  }

  h1 span {
    color: #65d4ff;
  }

  i {
    display: block;
    width: 34px;
    height: 2px;
    margin: 20px 0 18px;
    background: #65d4ff;
    box-shadow: 0 0 12px rgba(101, 212, 255, 0.68);
  }

  p {
    font-size: 16px;
    line-height: 1.7;
    color: rgba(255, 255, 255, 0.86);
  }
}

.feature-list {
  width: min(100%, 390px);
  margin-top: clamp(24px, 4vh, 38px);
  display: grid;
  gap: 10px;
}

.feature-item {
  min-height: 66px;
  padding: 10px 14px;
  display: flex;
  align-items: center;
  gap: 14px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: rgba(18, 64, 131, 0.28);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(14px) saturate(115%);
  animation: enter-left 620ms var(--feature-delay) cubic-bezier(0, 0, 0.15, 1) both;
  transition: transform 220ms ease, background-color 220ms ease, border-color 220ms ease;

  &:hover {
    transform: translateX(5px);
    background: rgba(28, 84, 163, 0.4);
    border-color: rgba(255, 255, 255, 0.26);
  }
}

.feature-icon {
  width: 42px;
  height: 42px;
  flex: 0 0 42px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.16);
  font-size: 21px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);

  &.is-blue { color: #76cfff; }
  &.is-green { color: #72e2b0; }
  &.is-orange { color: #ffb06f; }
  &.is-violet { color: #c6a7ff; }
}

.feature-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;

  strong {
    font-size: 14px;
    line-height: 1.25;
    color: #fff;
  }

  small {
    font-size: 12px;
    line-height: 1.35;
    color: rgba(255, 255, 255, 0.67);
  }
}

.auth-form-area {
  position: relative;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow-y: auto;
  background: rgba(255, 255, 255, 0.84);
  backdrop-filter: blur(28px) saturate(120%);
}

.auth-footer {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-top: 1px solid rgba(22, 69, 125, 0.1);
  background: rgba(255, 255, 255, 0.9);
  color: #748197;
  font-size: 12px;
  backdrop-filter: blur(18px);
}

@keyframes enter-left {
  from { opacity: 0; transform: translateX(-22px); }
  to { opacity: 1; transform: translateX(0); }
}

@keyframes background-breathe {
  from { transform: scale(1.01); filter: saturate(0.96); }
  to { transform: scale(1.055); filter: saturate(1.08); }
}

@media (max-width: 1180px) {
  .auth-shell {
    grid-template-columns: minmax(430px, 0.92fr) minmax(480px, 1.08fr);
  }

  .brand-content {
    padding-inline: 38px;
  }

  .brand-copy h1 {
    font-size: 36px;
  }
}

@media (max-width: 920px) {
  .auth-scene {
    padding: 12px;
  }

  .auth-shell {
    width: min(560px, 100%);
    height: calc(100vh - 24px);
    min-height: 620px;
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 1fr) 62px;
  }

  .auth-brand {
    display: none;
  }

  .auth-form-area {
    background: rgba(255, 255, 255, 0.82);
  }
}

@media (max-width: 520px) {
  .auth-scene {
    padding: 0;
  }

  .auth-shell {
    width: 100%;
    height: 100vh;
    min-height: 580px;
    border: 0;
    border-radius: 0;
    grid-template-rows: minmax(0, 1fr) 58px;
  }

  .auth-footer {
    padding-inline: 14px;
    text-align: center;
    font-size: 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .brand-background,
  .brand-lockup,
  .brand-copy,
  .feature-item {
    animation: none;
  }
}
</style>
