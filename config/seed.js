const User = require('../models/User');
const Service = require('../models/Service');
const Counter = require('../models/Counter');
const Token = require('../models/Token');

// Unique keys make this safe when several Vercel instances start together.
const ensureDocument = async (Model, filter, data) => {
  const existing = await Model.findOne(filter);
  if (existing) return existing;
  try {
    return await Model.create(data);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const winner = await Model.findOne(filter);
    if (!winner) throw error;
    return winner;
  }
};

const seedData = async () => {
  try {
    await Promise.all([User.init(), Service.init(), Counter.init()]);
    let admin, userAthul, userPriya, userRahul;

    {
      console.log('🌱 Seeding initial QueueLess users...');

      // 1. Create Admin & Demo User
      admin = await ensureDocument(User, { email: 'admin@queueless.com' }, {
        name: 'System Admin',
        email: 'admin@queueless.com',
        password: 'admin123',
        role: 'admin',
        officeAccessCode: 'MACE-OFFICE-2026',
      });

      userAthul = await ensureDocument(User, { email: 'athul@example.com' }, {
        name: 'Athul',
        email: 'athul@example.com',
        password: 'user123',
        role: 'user',
      });

      userPriya = await ensureDocument(User, { email: 'priya@example.com' }, {
        name: 'Priya Sharma',
        email: 'priya@example.com',
        password: 'user123',
        role: 'user',
      });

      userRahul = await ensureDocument(User, { email: 'rahul@example.com' }, {
        name: 'Rahul Nair',
        email: 'rahul@example.com',
        password: 'user123',
        role: 'user',
      });
    }

    // 2. Ensure Default Services with College Access Keys exist
    const defaultServices = [
      {
        serviceName: 'College Office',
        code: 'A',
        description: 'Fee collection, document submissions & hall ticket inquiries',
        avgServiceTimeMinutes: 5,
        status: 'ACTIVE',
        accessCode: 'MACE-OFFICE',
        requireAccessCode: true,
      },
      {
        serviceName: 'Laboratory',
        code: 'B',
        description: 'Equipment allocation, project evaluations & lab clearances',
        avgServiceTimeMinutes: 8,
        status: 'ACTIVE',
        accessCode: 'MACE-LAB',
        requireAccessCode: true,
      },
      {
        serviceName: 'Clinic',
        code: 'C',
        description: 'Health consultations, first-aid & medical leave endorsements',
        avgServiceTimeMinutes: 7,
        status: 'ACTIVE',
        accessCode: 'MACE-CLINIC',
        requireAccessCode: true,
      },
      {
        serviceName: 'Certificate Section',
        code: 'D',
        description: 'Transcript issuance, bonafide & migration certificates',
        avgServiceTimeMinutes: 6,
        status: 'ACTIVE',
        accessCode: 'MACE-CERT',
        requireAccessCode: true,
      },
    ];

    for (const def of defaultServices) {
      const exists = await Service.findOne({ $or: [{ code: def.code }, { serviceName: def.serviceName }] });
      if (!exists) {
        await ensureDocument(Service, { serviceName: def.serviceName }, def);
      }
    }

    const allCurrentServices = await Service.find({ status: 'ACTIVE' });

    // 3. Ensure Default Counters exist and are assigned to valid services
    const counterNames = ['Counter 1', 'Counter 2', 'Counter 3', 'Counter 4'];
    let counter1 = null, counter2 = null;

    for (let i = 0; i < counterNames.length; i++) {
      const name = counterNames[i];
      let cnt = await Counter.findOne({ counterName: name });
      const targetSvc = allCurrentServices[i % allCurrentServices.length];

      if (!cnt) {
        if (!targetSvc) continue;
        cnt = await ensureDocument(Counter, { counterName: name }, {
          counterName: name,
          service: targetSvc ? targetSvc._id : null,
          status: 'ACTIVE',
        });
      } else {
        const svcExists = cnt.service ? await Service.findById(cnt.service) : null;
        if (!svcExists && targetSvc) {
          cnt.service = targetSvc._id;
          if (cnt.status === 'INACTIVE') cnt.status = 'ACTIVE';
          await cnt.save();
        }
      }

      if (name === 'Counter 1') counter1 = cnt;
      if (name === 'Counter 2') counter2 = cnt;
    }

    const serviceOffice = await Service.findOne({ code: 'A' }) || allCurrentServices[0];
    const serviceLab = await Service.findOne({ code: 'B' }) || allCurrentServices[1] || serviceOffice;

    // 4. Create Initial Tokens if none exist
    const tokenCount = await Token.countDocuments();
    if (!process.env.VERCEL && tokenCount === 0 && userAthul && serviceOffice && counter1) {
      // Completed history tokens
      await Token.create({
        tokenNumber: 'A015',
        sequenceNumber: 15,
        user: userAthul._id,
        service: serviceOffice._id,
        counter: counter1._id,
        status: 'COMPLETED',
        calledAt: new Date(Date.now() - 45 * 60 * 1000),
        completedAt: new Date(Date.now() - 40 * 60 * 1000),
      });

      if (counter2 && serviceLab) {
        await Token.create({
          tokenNumber: 'B008',
          sequenceNumber: 8,
          user: userPriya._id,
          service: serviceLab._id,
          counter: counter2._id,
          status: 'COMPLETED',
          calledAt: new Date(Date.now() - 30 * 60 * 1000),
          completedAt: new Date(Date.now() - 22 * 60 * 1000),
        });
      }

      // Now Serving Token
      const servingToken = await Token.create({
        tokenNumber: 'A021',
        sequenceNumber: 21,
        user: userPriya._id,
        service: serviceOffice._id,
        counter: counter1._id,
        status: 'CALLED',
        calledAt: new Date(Date.now() - 3 * 60 * 1000),
      });

      counter1.currentServingToken = servingToken._id;
      counter1.status = 'BUSY';
      await counter1.save();

      // Waiting queue
      await Token.create({
        tokenNumber: 'A022',
        sequenceNumber: 22,
        user: userRahul._id,
        service: serviceOffice._id,
        status: 'WAITING',
        estimatedWaitMinutes: 5,
      });

      await Token.create({
        tokenNumber: 'A023',
        sequenceNumber: 23,
        user: userPriya._id,
        service: serviceOffice._id,
        status: 'WAITING',
        estimatedWaitMinutes: 10,
      });

      await Token.create({
        tokenNumber: 'A024',
        sequenceNumber: 24,
        user: admin._id,
        service: serviceOffice._id,
        status: 'WAITING',
        estimatedWaitMinutes: 15,
      });
    }

    console.log('✅ System Database Initialized & Services Configured Successfully!');
  } catch (error) {
    console.error('Seed data error:', error);
    throw error;
  }
};

module.exports = seedData;
